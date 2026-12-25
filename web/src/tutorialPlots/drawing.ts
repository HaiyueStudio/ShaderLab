// Cartesian diagrams use [-2,2] × [-1,1]. All coordinates are in lesson units.
export type Point = [number, number];
export const mint = '#51e0c0',
  blue = '#67bbff',
  gold = '#ffbe78',
  quiet = '#52667e',
  white = '#e5f3ff',
  wash = '#164542',
  ink = '#101c2b';
export const tau = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(x, b));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const fract = (v: number) => v - Math.floor(v);
export const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
export const f = (n: number, d = 2) => Number(n.toFixed(d)).toFixed(d);
export const rgb = (r: number, g: number, b: number) =>
  'rgb(' + [r, g, b].map((v) => Math.round(255 * clamp(v))).join(',') + ')';
export const polar = (a: number, r: number): Point => [r * Math.cos(a), r * Math.sin(a)];
export const sample = (n: number, fn: (t: number) => Point) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
export const distance = ([x, y]: Point, [a, b]: Point) => Math.hypot(x - a, y - b);
export function closest([x, y]: Point, [a, b]: Point, [c, d]: Point): Point {
  const u = c - a,
    v = d - b,
    t = clamp(((x - a) * u + (y - b) * v) / Math.max(u * u + v * v, 1e-9));
  return [a + t * u, b + t * v];
}
export function demo(
  label: string,
  min: number,
  max: number,
  start: number,
  explanation: string,
  draw: (p: Plot, v: number) => string,
  step = 0.01,
) {
  return { label, min, max, start, explanation, draw, step };
}
export type Diagrams = Record<string, ReturnType<typeof demo>>;
export class Plot {
  constructor(readonly ctx: CanvasRenderingContext2D) {}
  clear() {
    const c = this.ctx;
    c.setTransform(180, 0, 0, -180, 360, 180);
    c.clearRect(-2, -1, 4, 2);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let i = -8; i <= 8; i++) this.line([i / 4, -1], [i / 4, 1], '#1b2c3c', 1);
    for (let i = -4; i <= 4; i++) this.line([-2, i / 4], [2, i / 4], '#1b2c3c', 1);
  }
  path(points: Point[], color = mint, width = 3, fill = '') {
    const c = this.ctx;
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    if (fill) {
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    }
    if (width) {
      c.lineWidth = width / 180;
      c.strokeStyle = color;
      c.stroke();
    }
  }
  line(a: Point, b: Point, color = quiet, width = 2) {
    this.path([a, b], color, width);
  }
  arrow(a: Point, b: Point, color = mint) {
    this.line(a, b, color, 4);
    const r = Math.min(0.09, distance(a, b) * 0.4);
    const angle = Math.atan2(a[1] - b[1], a[0] - b[0]);
    for (const d of [-0.5, 0.5])
      this.line(b, [b[0] + r * Math.cos(angle + d), b[1] + r * Math.sin(angle + d)], color, 4);
  }
  circle([x, y]: Point, r: number, color = mint, fill = '', width = 3) {
    const c = this.ctx;
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    c.strokeStyle = color;
    c.lineWidth = width / 180;
    c.stroke();
  }
  dot(point: Point, color = gold, r = 0.045) {
    this.circle(point, r, ink, color, 2);
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }
  text(x: number, y: number, text: string, color = white) {
    const c = this.ctx;
    c.save();
    c.scale(1, -1);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '0.14px Consolas, monospace';
    c.fillStyle = color;
    c.fillText(text, x, -y);
    c.restore();
  }
  // Plot a scalar response over the unit interval and mark the current sample.
  graph(fn: (x: number) => number, t: number, color = mint) {
    const point = (u: number): Point => [3.2 * u - 1.6, 1.36 * fn(u) - 0.68];
    this.line([-1.6, -0.68], [1.6, -0.68]);
    this.line([-1.6, -0.68], [-1.6, 0.68]);
    this.path(sample(200, point), color);
    const a = point(t);
    this.line([a[0], -0.68], a, color, 2);
    this.dot(a, color);
    this.text(-1.78, 0.68, '1');
    this.text(-1.78, -0.68, '0');
  }
  strip(fn: (u: number) => string, y = 0, h = 0.78) {
    // Align samples with canvas pixels so adjacent translucent edges never form seams.
    for (let i = 0; i < 576; i++) this.rect((i - 288) / 180, y - h / 2, 1 / 180, h, fn((i + 0.5) / 576));
  }
}
