// Icons for the dirt buttons, drawn on a 24 × 24 grid. `fill` is solid, `line` is a stroke of the given width.
const wheel = (x, y, r = 3.6) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const gear = () => {
  let d = '';
  for (let i = 0; i < 32; i++) {
    const a = ((i - 0.5) / 32) * Math.PI * 2, r = i % 4 < 2 ? 10.8 : 8;
    d += `${i ? 'L' : 'M'}${(12 + Math.cos(a) * r).toFixed(2)} ${(12 + Math.sin(a) * r).toFixed(2)}`;
  }
  return `${d}Z${wheel(12, 12, 3.7)}`;
};
// a bike seen from the side, tipped by the button that uses it
const bike = `${wheel(4.6, 17)}${wheel(19.4, 17)}`, frame = 'M4.6 17L9.5 11.2H15.6L19.4 17M15.6 11.2L14.2 7.4H17M9.5 11.2L6.4 9.4';

export const ICONS = {
  left: { line: 'M15.5 4L7 12L15.5 20', width: 4.4 },
  right: { line: 'M8.5 4L17 12L8.5 20', width: 4.4 },
  // twist grip with the way to turn it
  gas: { fill: 'M2 11.5H16.5V19H2ZM17.6 9.6H20V20.9H17.6Z', cut: 'M5 11.5V19M8 11.5V19M11 11.5V19M14 11.5V19', line: 'M5 7.6C7.6 3.4 13 3 16.4 6.2', width: 2.4, tip: 'M19 9L13.6 7.8L18 3.6Z' },
  // disc and caliper
  brake: { fill: `${wheel(11, 12.5, 9)}${wheel(11, 12.5, 3)}`, cut: 'M11 6.2V6.3M16.4 9.4V9.5M16.4 15.6V15.7M11 18.7V18.8M5.6 15.6V15.7M5.6 9.4V9.5', tip: 'M17 3.4L23 7.4V15L18.6 13Z' },
  // a locked rear wheel and the marks it leaves
  slide: { fill: `${wheel(15.4, 9.6, 8)}${wheel(15.4, 9.6, 3)}`, line: 'M1.8 13.4H5.2M1.8 17.6H8M3 21.8H15', width: 2.5 },
  back: { fill: '', line: bike + frame, width: 2.1, turn: -34 },
  fwd: { fill: '', line: bike + frame, width: 2.1, turn: 30 },
  pause: { fill: 'M5 3.5H10V20.5H5ZM14 3.5H19V20.5H14Z' },
  play: { fill: 'M5 2.5L21 12L5 21.5Z' },
  reset: { line: 'M19.4 14.4A8 8 0 1 1 18 7', width: 3, tip: 'M21.8 2.6V10.4H14Z' },
  camera: { fill: `M2 7H7L8.8 4H15.2L17 7H22V20H2Z${wheel(12, 13.3, 4.4)}${wheel(12, 13.3, 2)}` },
  sound: { fill: 'M2 8.6H6.6L12.6 3.4V20.6L6.6 15.4H2Z', line: 'M15.6 8.4A5 5 0 0 1 15.6 15.6M18.2 5.2A9.4 9.4 0 0 1 18.2 18.8', width: 2.2 },
  muted: { fill: 'M2 8.6H6.6L12.6 3.4V20.6L6.6 15.4H2Z', line: 'M15.8 9L21.8 15M21.8 9L15.8 15', width: 2.4 },
  flag: { fill: 'M3 2H5.6V22.6H3ZM7 3H11V7H7ZM15 3H19V7H15ZM11 7H15V11H11ZM19 7H22.4V11H19ZM7 11H11V15H7ZM15 11H19V15H15Z', line: 'M6.4 3H22.4V15H6.4', width: 1.1 },
  gear: { fill: gear() },
  pad: { fill: `M7 5.5H17C20.6 5.5 23 11.6 23 16C23 20 19 20.2 17 17.2L15.6 15.4H8.4L7 17.2C5 20.2 1 20 1 16C1 11.6 3.4 5.5 7 5.5ZM6.2 8.2V10H4.4V12H6.2V13.8H8.2V12H10V10H8.2V8.2Z${wheel(15.4, 12, 1.4)}${wheel(18.2, 9.6, 1.4)}` },
  exit: { fill: 'M2 2.5H13V7H10.4V5H4.6V19H10.4V17H13V21.5H2Z', line: 'M8 12H17', width: 3, tip: 'M15.6 6.6L22.6 12L15.6 17.4Z' },
};

/** Draws an icon into a canvas context as a solid mask, `size` pixels across, centred on (x, y). */
export function drawIcon(ctx, name, x, y, size) {
  const icon = ICONS[name], k = size / 24;
  // drawn on its own so the cut-outs only go through the icon
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = Math.ceil(size * 1.2);
  const g = sheet.getContext('2d');
  g.translate(sheet.width / 2, sheet.height / 2);
  if (icon.turn) g.rotate((icon.turn * Math.PI) / 180);
  g.scale(k, k);
  g.translate(-12, icon.turn ? -13.4 : -12);
  g.lineCap = g.lineJoin = 'round';
  if (icon.fill) g.fill(new Path2D(icon.fill), 'evenodd');
  if (icon.line) { g.lineWidth = icon.width; g.stroke(new Path2D(icon.line)); }
  if (icon.tip) g.fill(new Path2D(icon.tip));
  if (icon.cut) { g.globalCompositeOperation = 'destination-out'; g.lineWidth = name === 'brake' ? 1.9 : 1.1; g.stroke(new Path2D(icon.cut)); }
  ctx.drawImage(sheet, x - sheet.width / 2, y - sheet.height / 2);
}
