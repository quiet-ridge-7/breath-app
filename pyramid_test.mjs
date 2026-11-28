// pyramid_test.mjs — ラプラシアンピラミッドの手法の試験(作り物の模様)。  実行: node pyramid_test.mjs
import { PYR, reduce, expand, laplacian, createPyramid } from "./pyramid.mjs";
import { blur } from "./track.mjs";
import { makeTexture, rand } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const info = (a) => (a.ok ? a.bpm.toFixed(2) + " 回/分" : "出さない: " + a.reason) + (a.reference ? " 参考" : "");
const W = 100, H = 60, all = () => true;

{
  const flat = laplacian(new Float32Array(150 * 56).fill(120), 150, 56);
  check("P1 一様な画像は、どの段の細かさの成分も 0。段の大きさは半分ずつ", flat.bands.map((b) => b.w + "x" + b.h).join() === "150x56,75x28,38x14" && flat.bands.every((b) => b.data.every((v) => Math.abs(v) < 1e-3)) && flat.rest.w === 19 && Math.abs(flat.rest.data[0] - 120) < 1e-3);
}
{
  const img = makeTexture(3, 6, 50).render(W, H), { bands, rest } = laplacian(img, W, H);
  let g = rest.data, gw = rest.w, gh = rest.h;
  for (let l = bands.length - 1; l >= 0; l--) { const b = bands[l], up = expand(g, gw, gh, b.w, b.h); g = Float32Array.from(b.data, (v, i) => v + up[i]); gw = b.w; gh = b.h; }
  const err = Math.max(...img.map((v, i) => Math.abs(v - g[i])));
  check("P2 段を足し戻すと、元の画像になる", err < 0.01, err.toFixed(5));
  const bright = laplacian(Float32Array.from(img, (v) => v + 15), W, H).bands;
  check("P3 全体が同じだけ明るくなっても、細かさの成分は変わらない", bands.every((b, l) => b.data.every((v, i) => Math.abs(v - bright[l].data[i]) < 1e-3)));
  const small = reduce(img, W, H);
  check("P4 半分にした画像の大きさ", small.w === 50 && small.h === 30 && small.data.length === 1500);
}
{
  const p = createPyramid(W, H, (x, y) => x < 40 && y < 20);
  const none = createPyramid(W, H, () => false);
  check("P5 使ってよい場所の画素だけを対象にする。少なすぎる時は、使えない", p.total === 40 * 20 + 20 * 10 + 10 * 5 && p.usable && none.total === 0 && !none.usable, String(p.total));
}

// 作り物の映像を流し込む。motion(t): 縦の動き(画素)
function run({ sec = 40, fps = 15, motion = () => 0, noise = 3, seed = 1, offset = () => 0, gain = () => 1, away = () => false, amp = 60 } = {}) {
  const tex = makeTexture(7 + seed, 6, amp), p = createPyramid(W, H, all);
  for (let k = 0; k < sec * fps; k++) {
    const t = k / fps;
    p.add(t, blur(tex.render(W, H, { dy: motion(t), noise, seed: seed * 100000 + k + 1, offset: offset(t), gain: gain(t) }), W, H), away(t));
  }
  return p.result();
}
const breathe = (bpm, a) => (t) => a * Math.sin((2 * Math.PI * bpm * t) / 60);

{
  const a = run({ motion: breathe(12, 0.3) });
  check("P6 画像から通しで: 12 回/分(0.3 画素)を、±1 で当てる", a.ok && Math.abs(a.bpm - 12) <= 1 && !a.reference && a.pixels.used === 3 * PYR.top && a.wave.length > 380, info(a) + " 画素 " + a.pixels.used + "/" + a.pixels.total);
}
{
  const bad = [];
  for (let s = 1; s <= 5; s++) { const a = run({ sec: 60, motion: breathe(18, 0.1), seed: s }); if (!a.ok || Math.abs(a.bpm - 18) > 1) bad.push(s + ": " + info(a)); }
  check("P7 小さい動き(0.1 画素)の 18 回/分(5通り)を、±1 で当てる(失敗は1回まで)", bad.length <= 1, bad.join(" / "));
}
{
  const given = [];
  for (let s = 1; s <= 20; s++) { const a = run({ sec: 60, seed: 20 + s }); if (a.ok) given.push(s + ":" + a.bpm.toFixed(1)); }
  check("P8 動きがなく、ざらつきだけ(20通り)では、回数を出さない(1回まで)", given.length <= 1, given.length + " 回 " + given.join(" "));
}
{
  const a = run({ sec: 60, offset: breathe(15, 3), seed: 50 });
  check("P9 全体の明るさが足し算で周期的に変わるだけでは、回数を出さない", !a.ok, info(a));
}
{
  const a = run({ sec: 40, motion: breathe(12, 0.3), away: () => true });
  check("P10 ずっと顔がずれている時は、除かずに計算した参考の波(回数は出さない)", !a.ok && a.reference && a.quality.unfiltered && a.quality.causes.away === 1 && a.wave.length > 380, info(a));
}
{
  const a = run({ sec: 60, motion: breathe(15, 0.3), away: (t) => t >= 20 && t < 23 });
  check("P11 途中の短いずれは除いて、15 回/分を当てる", a.ok && Math.abs(a.bpm - 15) <= 1 && a.quality.moved > 0.03 && a.quality.moved < 0.15, info(a) + " 除く " + a.quality.moved.toFixed(2));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
