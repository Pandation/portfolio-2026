// Petite algèbre 3D sur tableaux [x, y, z] et matrices 3×4 (lignes).
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => mul(a, 1 / (len(a) || 1));
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const apply = (m, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
  m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
  m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
];
export const compose = (a, b) => {
  const o = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0));
    }
  }
  return o;
};
export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
export const translate = (t) => [1, 0, 0, t[0], 0, 1, 0, t[1], 0, 0, 1, t[2]];
export const uniform = (k) => [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0];
export const rotate = (axis, angle) => {
  const [x, y, z] = norm(axis);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0, t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0, t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0];
};
// Rotation la plus courte de la direction a vers b.
export const align = (a, b) => {
  const u = norm(a);
  const v = norm(b);
  const axis = cross(u, v);
  return len(axis) < 1e-9 ? IDENTITY : rotate(axis, Math.acos(clamp(dot(u, v), -1, 1)));
};
// Étirement de facteur k le long de d.
export const stretch = (d, k) => {
  const [x, y, z] = norm(d);
  const s = k - 1;
  return [1 + s * x * x, s * x * y, s * x * z, 0, s * x * y, 1 + s * y * y, s * y * z, 0, s * x * z, s * y * z, 1 + s * z * z, 0];
};
export const around = (m, p) => compose(translate(p), compose(m, translate(mul(p, -1))));
export const invert = (m) => {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const D = 1 / (a * A + b * B + c * C);
  const r = [A * D, (c * h - b * i) * D, (b * f - c * e) * D, 0, B * D, (a * i - c * g) * D, (c * d - a * f) * D, 0, C * D, (b * g - a * h) * D, (a * e - b * d) * D, 0];
  const t = apply(r, [x, y, z]);
  [r[3], r[7], r[11]] = [-t[0], -t[1], -t[2]];
  return r;
};
