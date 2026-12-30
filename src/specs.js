// The Sur-Ron line-up. `wheelR` and `base` are measured from the models; the rest is tuned for the game.
// `grip` is the hardest the tyres can corner in m/s², `circle` the tightest turning radius in metres.
export const VEHICLES = {
  light: {
    name: 'Light Bee X', tag: 'Light trail bike', model: 'light', sound: 'electric',
    mass: 135, wheelR: 0.311, wheelW: 0.09, base: 1.26,
    rest: 0.36, spring: 5200, damper: 560, drive: 1750, top: 31, grip: 21, circle: 2.6, steer: 0.62,
    stats: { Speed: 6, Pull: 7, Air: 9 },
  },
  hyper: {
    name: 'Hyper Bee X', tag: 'Small, playful and quick to flick', model: 'hyper', sound: 'electric',
    mass: 115, wheelR: 0.2265, wheelW: 0.085, base: 1.035,
    rest: 0.3, spring: 5300, damper: 500, drive: 1450, top: 27, grip: 21.5, circle: 2.1, steer: 0.68,
    stats: { Speed: 4, Pull: 6, Air: 10 },
  },
  ultra: {
    name: 'Ultra Bee HP X', tag: 'Full-size off-road power', model: 'ultra', sound: 'electric',
    mass: 172, wheelR: 0.3253, wheelW: 0.1, base: 1.38,
    rest: 0.42, spring: 5800, damper: 680, drive: 2450, top: 38, grip: 21, circle: 3, steer: 0.58,
    stats: { Speed: 9, Pull: 10, Air: 7 },
  },
};
