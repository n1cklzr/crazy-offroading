# Off-Road Beasts

Cinematic mud racing in the browser: monster trucks, two-strokes and electric dirt bikes.

## Play

```
npm install
npm run dev      # play with live reload
npm run build    # one self-contained dist/index.html you can open directly
npm test         # headless physics check: every vehicle laps the course
```

## Controls

| Key | Action |
| --- | --- |
| W / S | Gas, brake and reverse |
| A / D | Steer. Airborne on a bike: whip (let go before landing) |
| Shift or Q | Lean back: wheelie with gas, backflip in the air |
| E | Lean forward |
| Space | Boost |
| R / C / M / P | Reset, camera, mute, pause |

Gamepads and touch screens work too.

## Code

| File | What lives there |
| --- | --- |
| `src/renderer.js` | WebGPU renderer (WebGL 2 fallback) and post-processing |
| `src/settings.js` | Quality presets and the settings screen |
| `src/world.js` | Track layout, jumps, mud pits, deformable ground |
| `src/specs.js` | Vehicle tuning |
| `src/vehicle.js` | Suspension, tyres, wheelies, air control, tricks, crashes |
| `src/rivals.js` | AI racers |
| `src/models.js` | Procedural trucks, bikes and riders |
| `src/scenery.js` | Sky, lights, terrain, trees, props |
| `src/effects.js` | Mud roost, smoke, lens splatter |
| `src/audio.js` | Synthesised engine and mud sounds |

All art and sound is generated in code, so there are no third-party assets. Vehicle names are original.
