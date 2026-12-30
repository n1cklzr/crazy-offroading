// The Sur-Ron line-up. Weight, power, wheel torque, top speed and wheel travel are the makers' figures; `wheelR`, `base`
// and the points of the bike are measured from the models. Metres, kilograms, watts, newton metres, metres per second.
//   rest: wheel travel       bikeY: centre of weight above the axles    seat: rider's centre of weight, [up, forward]
//   bar: [out, up, forward]  tail: [up, back]                           flick: how quickly the rider can tip it over
export const VEHICLES = {
  light: {
    name: 'Light Bee X', tag: 'Light trail bike', model: 'light', sound: 'electric',
    wheelR: 0.311, wheelW: 0.09, base: 1.26,
    mass: 65, rider: 75, power: 10000, torque: 295, top: 21.5, rest: 0.23, rake: 0.44,
    bikeY: 0.2, seat: [0.8, -0.06], bar: [0.37, 0.74, 0.3], tail: [0.55, -0.66], flick: 9.5, lock: 0.7,
    stats: { Speed: 6, Pull: 6, Weight: 5 },
  },
  hyper: {
    name: 'Hyper Bee X', tag: 'Small, playful and quick to flick', model: 'hyper', sound: 'electric',
    wheelR: 0.2265, wheelW: 0.085, base: 1.035,
    mass: 39, rider: 62, power: 8000, torque: 185, top: 18.5, rest: 0.18, rake: 0.44,
    bikeY: 0.18, seat: [0.72, -0.05], bar: [0.33, 0.62, 0.24], tail: [0.46, -0.54], flick: 10.5, lock: 0.75,
    stats: { Speed: 4, Pull: 7, Weight: 3 },
  },
  ultra: {
    name: 'Ultra Bee HP X', tag: 'Full-size off-road power', model: 'ultra', sound: 'electric',
    wheelR: 0.3253, wheelW: 0.1, base: 1.38,
    mass: 88.5, rider: 75, power: 24500, torque: 520, top: 27, rest: 0.27, rake: 0.46,
    bikeY: 0.24, seat: [0.88, -0.06], bar: [0.41, 0.82, 0.32], tail: [0.62, -0.74], flick: 8.5, lock: 0.7,
    stats: { Speed: 9, Pull: 10, Weight: 7 },
  },
};
