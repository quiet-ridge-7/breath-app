// track_test.mjs — 作り物の画像で、点の追跡を確かめる。  実行: node track_test.mjs
import { TR, blur, selectPoints, createTracker } from "./track.mjs";
import { makeTexture, rand } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const W = 240, H = 200;
const tex = makeTexture();
const frame = (opt = {}) => blur(tex.render(W, H, opt), W, H);
const med = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
const run = (a, b) => { const tr = createTracker(a, W, H); return { tr, r: tr.update(b) }; };

const base = frame();
const pts = selectPoints(base, W, H);
check("T1 模様のある画像で、点が選べる", pts.length >= 20 && pts.length <= TR.maxPoints, pts.length + " 点");
check("T2 点は、端から離れ、近すぎない", pts.every((p) => p.x >= TR.margin && p.x < W - TR.margin && p.y >= TR.margin && p.y < H - TR.margin && pts.every((q) => q === p || Math.hypot(p.x - q.x, p.y - q.y) >= TR.minDist)));
const flat = new Float32Array(W * H).fill(128);
check("T3 模様の無い画像では、点が選ばれない", selectPoints(flat, W, H).length === 0);
const noiseOnly = (() => { const r = rand(5), g = new Float32Array(W * H); for (let i = 0; i < g.length; i++) g[i] = 128 + (r() - 0.5) * 6; return blur(g, W, H); })();
check("T4 ざらつきだけの画像でも、点が選ばれない", selectPoints(noiseOnly, W, H).length === 0, selectPoints(noiseOnly, W, H).length + " 点");
check("T5 小さすぎる枠では、点が選ばれない(こわれない)", selectPoints(new Float32Array(20 * 20), 20, 20).length === 0);

for (const [dx, dy] of [[0.05, -0.05], [0.3, 0.2], [-0.7, 1.5], [0, 0.5]]) {
  const { r } = run(base, frame({ dx, dy }));
  const ex = med(Array.from(r.x, (v) => Math.abs(v - dx))), ey = med(Array.from(r.y, (v) => Math.abs(v - dy)));
  check(`T6 ずれ (${dx}, ${dy}) 画素を、当てる(誤差の中央値 0.03 未満)`, ex < 0.03 && ey < 0.03 && r.lost === 0, ex.toFixed(4) + ", " + ey.toFixed(4));
}
{
  const { r } = run(frame({ noise: 2, seed: 1 }), frame({ dx: 0.3, dy: -0.4, noise: 2, seed: 2 }));
  const ex = med(Array.from(r.x, (v) => Math.abs(v - 0.3))), ey = med(Array.from(r.y, (v) => Math.abs(v + 0.4)));
  check("T7 ざらつき(±2)があっても、追える(誤差の中央値 0.1 未満)", ex < 0.1 && ey < 0.1, ex.toFixed(4) + ", " + ey.toFixed(4));
}
{
  const { r } = run(base, frame({ dx: 0.4, dy: 0.3, gain: 1.15, offset: 12 }));
  const ex = med(Array.from(r.x, (v) => Math.abs(v - 0.4))), ey = med(Array.from(r.y, (v) => Math.abs(v - 0.3)));
  check("T8 明るさが変わっても、追える", ex < 0.04 && ey < 0.04 && r.lost === 0, ex.toFixed(4) + ", " + ey.toFixed(4));
}
{
  // 少しずつ 8 画素まで動く → 基準を取り直しながら、全体のずれを保つ
  const tr = createTracker(base, W, H);
  let r, rebased = 0, moved = 0;
  for (let k = 1; k <= 40; k++) { r = tr.update(frame({ dy: k * 0.2 })); rebased += r.rebased; moved += r.moved; }
  check("T9 少しずつ 8 画素動いても、基準を取り直して、追い続ける(誤差 0.2 未満)", Math.abs(med(Array.from(r.y)) - 8) < 0.2 && rebased >= 1 && moved === 0, "y=" + med(Array.from(r.y)).toFixed(3) + " 取り直し" + rebased + " 回");
}
{
  const tr = createTracker(base, W, H);
  const r = tr.update(frame({ dx: 30, dy: 25 }));
  check("T10 急に大きく動くと、「大きく動いた」になる", r.moved === true, "lost " + r.lost);
  const r2 = tr.update(frame({ dx: 30, dy: 25 }));
  check("T11 取り直したあとは、また追える", r2.moved === false && r2.lost <= tr.count / 4, "lost " + r2.lost + "/" + tr.count);
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
