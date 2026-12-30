# Off-Road Beasts

Cinematic mud racing in the browser: race the Sur-Ron Light Bee X, Hyper Bee X and Ultra Bee HP X. Always landscape: a phone held upright gets the game turned sideways.

## Play

```
npm install
npm run dev      # play with live reload
npm run build    # writes the finished, self-contained index.html to the top folder
npm test         # headless riding check: laps, landings, how calm the steering is, slides, wheelies and flips
```

## Hosting

GitHub Pages serves the top folder of the branch chosen in **Settings → Pages** at
https://n1cklzr.github.io/crazy-offroading/. `index.html`, `sw.js`, the manifest and the icons there are built files: edit
`web/` and `src/`, run `npm run build`, and commit the result. From there browsers can install it as an app that also
works offline. The icon is drawn by `tools/icon.py`.

## Controls

| Key | Action |
| --- | --- |
| W / S | Gas, brake and reverse |
| A / D | Steer. Airborne: whip (let go before landing) |
| Brake or boost while turning | Slide the back out |
| Shift or Q | Lean back: wheelie with gas, backflip in the air |
| E | Lean forward |
| Space | Boost |
| R / C / M / P | Reset, camera, mute, pause |

Gamepads and touch screens work too.

## Code

| File | What lives there |
| --- | --- |
| `src/renderer.js` | WebGPU renderer (WebGL 2 fallback), ambient occlusion, light shafts, bloom, ACES tone mapping |
| `src/settings.js` | Quality presets and the settings screen |
| `src/world.js` | Track layout, bends, banks, jumps, mud pits, deformable ground |
| `src/specs.js` | The bikes and their tuning |
| `src/vehicle.js` | How the bikes ride: suspension, lean and cornering, steering help, slides, wheelies, air control, tricks, wipeouts |
| `src/rivals.js` | AI racers |
| `src/bikes.js` | Unpacks the bike models; the shared mud-covered material |
| `src/models.js` | Bike rig (wheels, chain, fork, swingarm, shock, levers) and the rider's body; draws each as one shape |
| `src/dirt.js`, `src/icons.js` | The dirt buttons and the icons pressed into them |
| `src/textures.js` | Generated ground maps: normals, roughness, occlusion, caustics |
| `src/scenery.js` | Sky, fog, lights, terrain, water, trees, props |
| `src/effects.js` | Mud roost, smoke, lens splatter |
| `src/audio.js` | Synthesised motor and mud sounds |

Bikes are built by the Blender scripts in `assets/blender`. After changing one, repack it for the game (full and light version):

```
cd assets/blender
python export_game.py ultra_bee ../bikes/ultra_bee.bin
python export_game.py ultra_bee ../bikes/ultra_bee_low.bin --low
```

All art and sound is generated in code. The lettering font is Anton (SIL Open Font License).
