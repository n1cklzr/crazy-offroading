# Off-Road Beasts

Cinematic mud racing in the browser: race the Sur-Ron Light Bee X, Hyper Bee X and Ultra Bee HP X. Always landscape: a phone held upright gets the game turned sideways.

## Play

```
npm install
npm run dev      # play with live reload
npm run build    # writes the finished, self-contained index.html to the top folder
npm test         # headless riding check: no self-steering, true flight paths, turning, wheelies, slides, whole laps
```

## Hosting

GitHub Pages serves the top folder of the branch chosen in **Settings → Pages** at
https://n1cklzr.github.io/crazy-offroading/. `index.html`, `sw.js`, the manifest and the icons there are built files: edit
`web/` and `src/`, run `npm run build`, and commit the result. From there browsers can install it as an app that also
works offline. The icon is drawn by `tools/icon.py`.

## Controls

| Key | Action |
| --- | --- |
| W / S | Gas; brakes. Hold S when stopped to roll back |
| A / D | Lean into a turn. Airborne: whip |
| Space | Rear brake alone: slides the back out, saves a wheelie, drops the nose in the air |
| Shift, Q or ↓ | Weight back: with gas it wheelies, and goes over if you hold on |
| E or ↑ | Weight forward |
| ← ↑ ↓ → | One-handed: gas, brakes and lean (↑ ↓ move the rider once W or S is used) |
| R / C / M / P | Reset, camera, mute, pause |

Gamepad: left stick leans the bike, right stick moves the rider, right trigger gas, left trigger brakes, A or B rear brake.
Touch screens work too.

## Physics

`src/vehicle.js` simulates bike and rider as real weights at 480 steps a second: gravity of 9.81, springs and dampers, tyres
that build up grip and let go, spinning wheels that lift or drop the nose in the air, counter-steering, a rider who
moves. The rivals ride the same simulation. **Riding help** in the settings is the skill added on top (feathered gas and
brakes, balance); *Off* leaves raw physics, where full gas from a standstill puts the bike on its back.

## Code

| File | What lives there |
| --- | --- |
| `src/renderer.js` | WebGPU renderer (WebGL 2 fallback), ambient occlusion, light shafts, bloom, ACES tone mapping |
| `src/settings.js` | Quality presets and the settings screen |
| `src/world.js` | Track layout, bends, banks, jumps, mud pits, deformable ground |
| `src/specs.js` | The bikes and their tuning |
| `src/vehicle.js` | The simulation of bike and rider, the riding help, tricks and wipeouts |
| `src/thrown.js` | A rider who has come off |
| `src/autopilot.js` | Rides with the player's controls: drives the rivals and the tests |
| `src/rivals.js` | The other racers |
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
