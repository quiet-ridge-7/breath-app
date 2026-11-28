// test_images.mjs — 試験用の、作り物の模様(本物の映像は使わない)
export function rand(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// なめらかな、まだら模様。render(w, h, { dx, dy }) で、模様を (dx, dy) 画素だけ、ずらして描く
export function makeTexture(seed = 7, cell = 6, amp = 60) {
  const S = 256, r = rand(seed), grid = Float32Array.from({ length: S * S }, () => r() * 2 - 1);
  const at = (i, j) => grid[(((j % S) + S) % S) * S + (((i % S) + S) % S)];
  const smooth = (t) => t * t * (3 - 2 * t);
  const value = (x, y) => {
    const gx = x / cell, gy = y / cell, i = Math.floor(gx), j = Math.floor(gy), u = smooth(gx - i), v = smooth(gy - j);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  return {
    render(w, h, { dx = 0, dy = 0, gain = 1, offset = 0, noise = 0, seed: ns = 3 } = {}) {
      const g = new Float32Array(w * h), n = rand(ns);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = (128 + amp * value(x - dx, y - dy)) * gain + offset + (noise ? (n() * 2 - 1) * noise : 0);
      return g;
    },
  };
}
