// Every rideable beast. Brand-free names on purpose.
export const VEHICLES = {
  mammoth: {
    name: 'MAMMOTH 6.7', tag: 'Monster mud truck', kind: 'truck', sound: 'v8', color: 0x9b1208,
    mass: 2600, size: [2.3, 1.1, 4.6], wheelR: 0.85, wheelW: 0.65, track: 2.5, base: 3.5,
    rest: 0.75, spring: 30000, damper: 5200, drive: 24000, top: 34, grip: 1.25, steer: 0.55,
    stats: { speed: 6, accel: 6, mud: 10, air: 3 },
  },
  dune: {
    name: 'DUNE WRAITH', tag: 'Trophy race truck', kind: 'truck', sound: 'v8', color: 0x0d3b66,
    mass: 1900, size: [2.1, 0.85, 4.4], wheelR: 0.62, wheelW: 0.45, track: 2.3, base: 3.2,
    rest: 0.7, spring: 23000, damper: 3900, drive: 20000, top: 44, grip: 1.3, steer: 0.55,
    stats: { speed: 9, accel: 7, mud: 7, air: 6 },
  },
  smoker: {
    name: 'SMOKER 300', tag: 'Two-stroke dirt bike', kind: 'bike', sound: 'twostroke', color: 0xe8590c,
    mass: 180, size: [0.35, 0.5, 1.5], wheelR: 0.48, wheelW: 0.13, track: 0, base: 1.46,
    rest: 0.45, spring: 5200, damper: 650, drive: 2000, top: 36, grip: 1.3, steer: 0.5,
    stats: { speed: 8, accel: 8, mud: 6, air: 8 },
  },
  hornet: {
    name: 'VOLT HORNET', tag: 'Light electric trail bike', kind: 'bike', sound: 'electric', color: 0x2f3b2a,
    mass: 135, size: [0.28, 0.45, 1.3], wheelR: 0.42, wheelW: 0.12, track: 0, base: 1.26,
    rest: 0.4, spring: 4200, damper: 500, drive: 1550, top: 29, grip: 1.25, steer: 0.55,
    stats: { speed: 6, accel: 9, mud: 5, air: 9 },
  },
  varga: {
    name: 'VARGA MX-E', tag: 'Electric motocross weapon', kind: 'bike', sound: 'electric', color: 0xb8bcc2,
    mass: 188, size: [0.35, 0.5, 1.5], wheelR: 0.48, wheelW: 0.13, track: 0, base: 1.48,
    rest: 0.45, spring: 5400, damper: 680, drive: 2400, top: 39, grip: 1.3, steer: 0.48,
    stats: { speed: 9, accel: 10, mud: 6, air: 7 },
  },
};
