// WebGPU renderer (with automatic WebGL 2 fallback) and the post-processing chain.
import * as THREE from 'three';
import { pass, renderOutput, uniform, screenUV, vec2, vec3, vec4, float, mix, screenSize, smoothstep, dot, fract, sin, Fn } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { ao } from 'three/examples/jsm/tsl/display/GTAONode.js';
import { godrays } from 'three/examples/jsm/tsl/display/GodraysNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

export async function createRenderer(canvas, forceWebGL) {
  const make = async (webgl) => {
    const r = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: webgl, powerPreference: 'high-performance' });
    await r.init();
    return r;
  };
  let renderer;
  try { renderer = await make(forceWebGL); } catch (e) {
    console.warn('WebGPU unavailable, using WebGL 2', e);
    renderer = await make(true);
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

/** What is actually doing the drawing, for the menu and for picking defaults. */
export async function describeGPU(renderer) {
  const webgpu = !!renderer.backend.isWebGPUBackend;
  let name = '', fallback = false;
  try {
    if (webgpu) {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      const i = adapter?.info ?? {};
      name = i.description || [i.vendor, i.architecture].filter(Boolean).join(' ');
      fallback = !!i.isFallbackAdapter;
    } else {
      const gl = renderer.backend.gl;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      name = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    }
  } catch { /* some browsers hide this */ }
  return { api: webgpu ? 'WebGPU' : 'WebGL 2', name, software: fallback || SOFTWARE.test(name) };
}

/** Nine taps round each pixel, enough to hide the grain of the half-size effects. */
const softened = (map) => Fn(() => {
  const step = vec2(1).div(screenSize).mul(1.6);
  let sum = map.sample(screenUV).r.mul(2);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1.4, 1.4], [-1.4, 1.4], [1.4, -1.4], [-1.4, -1.4]]) sum = sum.add(map.sample(screenUV.add(step.mul(vec2(x, y)))).r);
  return sum.div(10);
})();

export function createPost(renderer, scene, camera, sun) {
  const time = uniform(0), rush = uniform(0);
  let pipeline = null, nodes = [];

  function build(quality) {
    nodes.forEach((n) => n.dispose?.());
    pipeline?.dispose?.();
    pipeline = new THREE.RenderPipeline(renderer);
    pipeline.outputColorTransform = false; // tone mapping happens before the grade
    if (quality.rays && quality.shadows > 0 && !sun.shadow.map) { // the light shafts need the shadow map to exist already
      const small = new THREE.RenderTarget(8, 8);
      renderer.setRenderTarget(small);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      small.dispose();
    }
    // effects that read depth cannot work on a multisampled picture, so those smooth the edges afterwards instead
    const rays = quality.rays && quality.shadows > 0, readsDepth = quality.ao || rays;
    const scenePass = pass(scene, camera, { samples: quality.aa && !readsDepth ? 4 : 0 });
    const source = scenePass.getTextureNode(), depth = readsDepth ? scenePass.getTextureNode('depth') : null;
    nodes = [scenePass];

    let color = source;
    if (quality.blur) {
      // speed blur grows towards the edges only
      color = Fn(() => {
        const d = screenUV.sub(0.5);
        const stride = d.mul(rush.mul(dot(d, d)).mul(0.042));
        let sum = vec3(0);
        for (let i = 0; i < 5; i++) sum = sum.add(source.sample(screenUV.sub(stride.mul(float(i)))).rgb);
        return vec4(sum.div(5), 1);
      })();
    }
    if (quality.ao) {
      const shade = ao(depth, null, camera); // ambient occlusion: the dark in every gap and under every edge
      shade.resolutionScale = 0.5;
      shade.radius.value = 0.55;
      shade.thickness.value = 0.7;
      shade.scale.value = 1.15;
      shade.samples.value = quality.preset === 'ultra' ? 16 : 10;
      nodes.push(shade);
      const soft = softened(shade.getTextureNode());
      color = vec4(color.rgb.mul(mix(vec3(0.16, 0.13, 0.12), vec3(1), soft)), 1);
    }
    if (rays) {
      const shafts = godrays(depth, camera, sun); // volumetric light: marches through the shadow map
      shafts.raymarchSteps.value = quality.preset === 'ultra' ? 40 : 22;
      shafts.density.value = 0.55;
      shafts.maxDensity.value = 0.32;
      shafts.distanceAttenuation.value = 1.2;
      nodes.push(shafts);
      color = vec4(color.rgb.add(vec3(1, 0.68, 0.4).mul(softened(shafts.getTextureNode())).mul(0.6)), 1);
    }
    if (quality.bloom) {
      const glow = bloom(source, 0.4, 0.55, 1.0);
      nodes.push(glow);
      color = color.add(glow);
    }
    let mapped = renderOutput(color);
    if (quality.aa && readsDepth) { mapped = fxaa(mapped); nodes.push(mapped); }
    pipeline.outputNode = Fn(() => {
      const d = screenUV.sub(0.5), r2 = dot(d, d);
      let c = mapped.rgb;
      const l = dot(c, vec3(0.299, 0.587, 0.114));
      c = c.mul(mix(vec3(0.9, 1.0, 1.1), vec3(1.08, 1.0, 0.9), smoothstep(0.1, 0.7, l)));
      c = mix(vec3(l), c, 1.08);
      c = mix(c, c.mul(c).mul(vec3(3).sub(c.mul(2))), 0.25);
      c = c.mul(float(1).sub(r2.mul(0.75)));
      const grain = fract(sin(dot(screenUV.add(fract(time)), vec2(12.9898, 78.233))).mul(43758.5453));
      return vec4(c.add(grain.sub(0.5).mul(0.03)), 1);
    })();
  }

  return {
    build,
    render(now, speedRush) {
      time.value = now * 0.001;
      rush.value = speedRush;
      pipeline.render();
    },
  };
}
