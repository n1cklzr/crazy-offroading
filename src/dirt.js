// Buttons made of dirt: each one is a lumpy slab, lit from the top left, with its label and icon pressed into it.
import { drawIcon } from './icons.js';

const TILE = 512;
let ground = null, pebbles = null;

/** Repeating noise and a repeating scatter of small stones, shared by every slab. */
function prepare() {
  ground = new Float32Array(TILE * TILE);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let cells = 8, weight = 0.5; cells <= 256; cells *= 2, weight *= 0.55) {
    const grid = Float32Array.from({ length: cells * cells }, random), size = TILE / cells;
    for (let y = 0; y < TILE; y++) {
      const gy = y / size, y0 = gy | 0, fy = gy - y0, sy = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % cells;
      for (let x = 0; x < TILE; x++) {
        const gx = x / size, x0 = gx | 0, fx = gx - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % cells;
        const top = grid[y0 * cells + x0] * (1 - sx) + grid[y0 * cells + x1] * sx;
        const low = grid[y1 * cells + x0] * (1 - sx) + grid[y1 * cells + x1] * sx;
        ground[y * TILE + x] += (top * (1 - sy) + low * sy - 0.5) * weight * 2;
      }
    }
  }
  pebbles = new Float32Array(TILE * TILE);
  for (let i = 0; i < 520; i++) {
    const r = 2 + random() ** 3 * 9, cx = random() * TILE, cy = random() * TILE, squash = 0.7 + random() * 0.6;
    for (let y = -r | 0; y <= r; y++) {
      for (let x = -r | 0; x <= r; x++) {
        const d = 1 - (x * x * squash + (y * y) / squash) / (r * r);
        if (d <= 0) continue;
        const at = (((cy + y) | 0) + TILE) % TILE * TILE + (((cx + x) | 0) + TILE) % TILE;
        pebbles[at] = Math.max(pebbles[at], Math.sqrt(d) * r);
      }
    }
  }
}

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function blur(src, w, h, r) {
  const out = new Float32Array(src.length);
  for (const [n, m, step, jump] of [[h, w, 1, w], [w, h, w, 1]]) {
    const from = step === 1 ? src : out.slice();
    for (let i = 0; i < n; i++) {
      let sum = 0;
      const at = (j) => from[i * jump + Math.min(m - 1, Math.max(0, j)) * step];
      for (let j = -r; j <= r; j++) sum += at(j);
      for (let j = 0; j < m; j++) { out[i * jump + j * step] = sum / (2 * r + 1); sum += at(j + r + 1) - at(j - r); }
    }
  }
  return out;
}

const BLEED = 12; // css pixels the slab may spill past its button
function paint(button, canvas, label, seed) {
  const icon = button.dataset.icon, round = button.classList.contains('round');
  const cssW = button.offsetWidth, cssH = button.offsetHeight;
  if (!cssW || !cssH) return;
  const k = Math.min(2, Math.max(1, devicePixelRatio)), w = Math.round((cssW + BLEED * 2) * k), h = Math.round((cssH + BLEED * 2) * k);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // the label, as a mask
  const size = parseFloat(getComputedStyle(button).fontSize) * k;
  ctx.font = `400 ${size}px Anton, Impact, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.045}px`;
  const box = ctx.measureText(label), left = getComputedStyle(button).textAlign === 'left';
  if (round) { // icon with a small label under it, or alone when there is no room
    const named = cssH > 60 && !button.dataset.bare, across = cssH * k * (named ? 0.47 : 0.54);
    drawIcon(ctx, icon, w / 2, h / 2 - (named ? cssH * k * 0.1 : 0), across);
    if (named) ctx.fillText(label, (w - box.width) / 2, h / 2 + cssH * k * 0.33);
  } else {
    const glyph = icon ? size * 0.98 : 0, gap = icon ? size * 0.42 : 0;
    const from = left ? (BLEED + cssH * 0.36) * k : (w - box.width - glyph - gap) / 2 + size * 0.02;
    if (icon) drawIcon(ctx, icon, from + glyph / 2, h / 2, glyph);
    ctx.fillText(label, from + glyph + gap, h / 2 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  }
  const image = ctx.getImageData(0, 0, w, h), px = image.data;
  const ink = new Float32Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = px[i * 4 + 3] / 255;
  const press = blur(ink, w, h, Math.max(1, Math.round(k * 1.1)));
  const halo = blur(ink, w, h, Math.round(k * 5));

  // heights in css pixels
  const high = new Float32Array(w * h), cover = new Float32Array(w * h), stones = new Float32Array(w * h);
  const ox = seed * 97, oy = seed * 53, half = [cssW / 2, cssH / 2], corner = round ? cssH / 2 : Math.min(16, cssH * 0.3);
  const tile = (t, x, y) => t[((y | 0) % TILE + TILE) % TILE * TILE + ((x | 0) % TILE + TILE) % TILE];
  const soft = Math.min(1, 0.45 + cssH / 170); // small slabs get gentler lumps
  const ragged = round ? Math.min(0.62, cssH / 190) : 1; // small round ones keep their shape
  const treadEnd = left ? cssW - 14 : -1, treadWide = Math.min(cssH * 0.72, 46);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, u = x / k - BLEED, v = y / k - BLEED;
      const grit = tile(ground, u * 11 + ox, v * 11 + oy), rough = tile(ground, u * 2.1 + ox, v * 2.1 + oy), fine = tile(ground, u * 5.3 + oy, v * 5.3 + ox);
      const qx = Math.abs(u - half[0]) - half[0] + corner + 3, qy = Math.abs(v - half[1]) - half[1] + corner + 3;
      const inside = corner - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0) + (rough * 13 + fine * 5) * ragged;
      const stone = tile(pebbles, u * 1.5 + oy, v * 1.5 + ox);
      const crumb = stone > (round ? 3.6 : 2.6) && inside > (round ? -5 : -9) && fine > -0.05 ? 1 : 0; // loose bits round the edge
      cover[i] = Math.max(smooth(0, 1.1, inside), crumb * smooth(2.6, 3.4, stone));
      let z = (Math.sqrt(Math.min(1, Math.max(0, inside) / 13)) * 6 + rough * 6 + fine * 2.1 + grit * 1.1) * soft;
      const calm = 1 - Math.min(1, halo[i] * 3.2);
      stones[i] = smooth(1, 2.4, stone) * calm;
      z += Math.min(stone, 5) * 0.6 * calm * soft;
      if (treadEnd > 0) { // a knobbly tyre has rolled over the far end
        const across = v - half[1], along = u - treadEnd + 78;
        if (along > 0) {
          const knob = Math.sin((along + Math.abs(across) * 0.55) * 0.42) > -0.05 && Math.abs(Math.abs(across) - treadWide * 0.26) < treadWide * 0.19;
          z -= (knob ? 3.4 : 0.9) * smooth(0, 26, along) * (Math.abs(across) < treadWide * 0.5 ? 1 : 0) * (1 - Math.min(1, halo[i] * 4));
        }
      }
      high[i] = z * (1 - Math.min(0.75, press[i] * 0.75)) + halo[i] * 1.6 - press[i] * 4.5;
    }
  }
  const relief = blur(high, w, h, Math.max(1, Math.round(k * 0.5)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, at = (dx, dy) => relief[Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))];
      const gx = (at(1, 0) - at(-1, 0)) * k * 0.5, gy = (at(0, 1) - at(0, -1)) * k * 0.5, n = 1 / Math.hypot(gx, gy, 1);
      const light = Math.max(0, (gx * 0.45 + gy * 0.68 + 0.62) * n);
      const wet = Math.max(0, (gx * 0.3 + gy * 0.5 + 0.86) * n) ** 34;
      const tone = tile(ground, (x / k) * 1.3 + oy, (y / k) * 1.3 + ox) + 0.5, s = stones[i];
      let r = 62 + tone * 42, g = 42 + tone * 29, b = 27 + tone * 20;
      r += (118 - r) * s * 0.6; g += (104 - g) * s * 0.6; b += (92 - b) * s * 0.6;
      const shade = 0.3 + light * 0.98;
      r *= shade; g *= shade; b *= shade;
      // pale clay packed into the letters, with some dirt left on it
      const clay = smooth(0.35, 0.65, press[i]) * (0.98 - 0.4 * smooth(0.2, 0.5, tile(ground, (x / k) * 4 + ox, (y / k) * 4)));
      const face = 0.62 + light * 0.52;
      r += (250 * face - r) * clay; g += (229 * face - g) * clay; b += (196 * face - b) * clay;
      const shine = wet * 11 * (1 - clay);
      px[i * 4] = r + shine; px[i * 4 + 1] = g + shine; px[i * 4 + 2] = b + shine * 0.9; px[i * 4 + 3] = cover[i] * 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

const still = matchMedia('(prefers-reduced-motion: reduce)');
function crumble(button) {
  if (still.matches) return;
  for (let i = 0; i < 12; i++) {
    const bit = document.createElement('i');
    bit.className = 'crumb';
    const size = 3 + Math.random() * 7;
    bit.style.cssText = `left:${Math.random() * 100}%;width:${size}px;height:${size * 0.8}px;--x:${(Math.random() - 0.5) * 70}px;--y:${34 + Math.random() * 60}px;--r:${Math.random() * 500 - 250}deg`;
    bit.addEventListener('animationend', () => bit.remove());
    button.append(bit);
  }
}

/** Turns every `.dirt` button on the page into a slab. */
export function layDirt() {
  prepare();
  [...document.querySelectorAll('button.dirt')].forEach((button, i) => {
    const label = button.textContent.trim(), text = document.createElement('span'), canvas = document.createElement('canvas');
    text.textContent = label;
    button.replaceChildren(canvas, text);
    canvas.setAttribute('aria-hidden', 'true');
    button.addEventListener('pointerdown', () => crumble(button));
    let drawn = '';
    const redraw = () => paint(button, canvas, button.dataset.mark || label.toUpperCase(), i + 1);
    new ResizeObserver(() => {
      const size = `${button.offsetWidth}x${button.offsetHeight}`;
      if (size === drawn || !button.offsetWidth) return;
      drawn = size;
      redraw();
    }).observe(button);
    // the sound button swaps its icon
    new MutationObserver(redraw).observe(button, { attributeFilter: ['data-icon'] });
  });
}
