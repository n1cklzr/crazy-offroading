// The Sur-Ron line-up. `wheelR` and `base` are measured from the models; the rest is tuned for the game.
// `pull` is take-off acceleration and `grip` the hardest cornering, both in m/s²; `top` is in m/s; `circle` is the tightest
// turning radius in metres; `turn` is how hard the bars alone can pull it off its line; `flick` is how fast it drops into
// a lean; `scrub` is the speed a hard corner costs.
export const VEHICLES = {
  light: {
    name: 'Light Bee X', tag: 'Light trail bike', model: 'light', sound: 'electric',
    wheelR: 0.311, wheelW: 0.09, base: 1.26,
    rest: 0.36, pull: 12, top: 25, grip: 17.5, turn: 12.5, circle: 2.6, flick: 8, scrub: 9.5, steer: 0.62,
    stats: { Speed: 6, Pull: 7, Air: 9 },
  },
  hyper: {
    name: 'Hyper Bee X', tag: 'Small, playful and quick to flick', model: 'hyper', sound: 'electric',
    wheelR: 0.2265, wheelW: 0.085, base: 1.035,
    rest: 0.3, pull: 11.5, top: 22.5, grip: 18, turn: 13.5, circle: 2.1, flick: 9.5, scrub: 8.5, steer: 0.68,
    stats: { Speed: 4, Pull: 6, Air: 10 },
  },
  ultra: {
    name: 'Ultra Bee HP X', tag: 'Full-size off-road power', model: 'ultra', sound: 'electric',
    wheelR: 0.3253, wheelW: 0.1, base: 1.38,
    rest: 0.42, pull: 14.5, top: 29, grip: 17, turn: 11.5, circle: 3, flick: 7, scrub: 12, steer: 0.58,
    stats: { Speed: 9, Pull: 10, Air: 7 },
  },
};
