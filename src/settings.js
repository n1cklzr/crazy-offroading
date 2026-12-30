// Graphics, audio and camera options: presets, persistence and the settings screen.
export const PRESETS = {
  low:    { scale: 0.75, shadows: 0,    bloom: false, aa: false, scenery: 0.35, particles: 0.4, distance: 260, blur: false, rutRes: 1024, ao: false, water: false, rays: false },
  medium: { scale: 1,    shadows: 1024, bloom: false, aa: true,  scenery: 0.6,  particles: 0.7, distance: 360, blur: false, rutRes: 1024, ao: false, water: false, rays: false },
  high:   { scale: 1,    shadows: 2048, bloom: true,  aa: true,  scenery: 1,    particles: 1,   distance: 480, blur: true,  rutRes: 2048, ao: true,  water: true,  rays: true },
  ultra:  { scale: 1.5,  shadows: 4096, bloom: true,  aa: true,  scenery: 1,    particles: 1.6, distance: 700, blur: true,  rutRes: 2048, ao: true,  water: true,  rays: true },
};

const EXTRAS = { renderer: 'auto', autoRes: true, guide: true, splatter: true, shake: true, fps: false, volume: 0.7 };

export const OPTIONS = [
  { group: 'Graphics' },
  { key: 'preset', label: 'Quality preset', choices: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['custom', 'Custom']] },
  { key: 'scale', label: 'Resolution', choices: [[0.5, '50%'], [0.75, '75%'], [1, '100%'], [1.5, '150%'], [2, '200%']] },
  { key: 'shadows', label: 'Shadows', choices: [[0, 'Off'], [1024, 'Low'], [2048, 'High'], [4096, 'Ultra']] },
  { key: 'ao', label: 'Ambient occlusion', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'rays', label: 'Light shafts', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'water', label: 'Water reflections', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'bloom', label: 'Bloom', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'aa', label: 'Anti-aliasing', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'scenery', label: 'Scenery density', choices: [[0.35, 'Low'], [0.6, 'Medium'], [1, 'High']] },
  { key: 'particles', label: 'Mud particles', choices: [[0.4, 'Low'], [0.7, 'Medium'], [1, 'High'], [1.6, 'Extreme']] },
  { key: 'distance', label: 'View distance', choices: [[260, 'Near'], [360, 'Medium'], [480, 'Far'], [700, 'Very far']] },
  { key: 'blur', label: 'Speed blur', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'rutRes', label: 'Mud rut detail', choices: [[1024, 'Standard'], [2048, 'High']] },
  { key: 'renderer', label: 'Renderer (reloads)', choices: [['auto', 'WebGPU'], ['webgl', 'WebGL 2']] },
  { key: 'autoRes', label: 'Lower quality if slow', choices: [[false, 'Off'], [true, 'On']] },
  { group: 'Game' },
  { key: 'guide', label: 'Steering help', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'splatter', label: 'Mud on camera', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'shake', label: 'Camera shake', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'fps', label: 'Frame rate counter', choices: [[false, 'Off'], [true, 'On']] },
  { key: 'volume', label: 'Volume', choices: [[0, 'Off'], [0.35, 'Low'], [0.7, 'Medium'], [1, 'Max']] },
];

const STORE = 'offroad-beasts.settings';

export function createSettings(defaultPreset) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* storage unavailable */ }
  const preset = saved.preset || defaultPreset;
  const values = { preset, ...PRESETS[preset === 'custom' ? defaultPreset : preset], ...EXTRAS };
  // only accept saved values that are still offered
  for (const o of OPTIONS) {
    if (o.key in saved && o.choices.some(([v]) => v === saved[o.key])) values[o.key] = saved[o.key];
  }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(values)); } catch { /* ignore */ } };

  return {
    values,
    /** Draws the rows into `root`; `changed(key)` runs after every edit. */
    mount(root, changed) {
      const selects = {};
      for (const o of OPTIONS) {
        if (o.group) {
          const h = document.createElement('h3');
          h.textContent = o.group;
          root.append(h);
          continue;
        }
        const row = document.createElement('label');
        row.className = 'option';
        const name = document.createElement('span');
        name.textContent = o.label;
        const select = document.createElement('select');
        select.id = `set-${o.key}`;
        o.choices.forEach(([, text], i) => select.add(new Option(text, i)));
        select.addEventListener('change', () => {
          values[o.key] = o.choices[select.value][0];
          if (o.key === 'preset') Object.assign(values, PRESETS[values.preset]);
          else if (o.key in PRESETS.low) values.preset = 'custom';
          refresh();
          save();
          changed(o.key);
        });
        selects[o.key] = select;
        row.append(name, select);
        root.append(row);
      }
      function refresh() {
        for (const o of OPTIONS) if (o.key) selects[o.key].value = o.choices.findIndex(([v]) => v === values[o.key]);
      }
      refresh();
    },
  };
}
