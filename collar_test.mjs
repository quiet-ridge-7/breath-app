// collar_test.mjs — 作り物の画像で、襟の線の検出を確かめる。  実行: node collar_test.mjs
import { COLLAR, collarArea, findCollar, smoothLine } from "./collar.mjs";
import { twoBoxes } from "./guide.mjs";
import { blur } from "./track.mjs";
import { makeTexture, rand } from "./test_images.mjs";
import { makeFace } from "./test_face.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const W = 160, H = 104;
// line(x) より上を above、下を below の明るさにする
function scene(line, { above = 170, below = 60, noise = 0, seed = 1, extra = null } = {}) {
  const g = new Float32Array(W * H), r = rand(seed);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = y < line(x) ? above : below;
    if (extra) v = extra(x, y, v);
    g[y * W + x] = v + (noise ? (r() - 0.5) * 2 * noise : 0);
  }
  return blur(g, W, H);
}
const err = (res, line) => (res.found ? Math.max(...res.ys.slice(3, W - 3).map((y, i) => Math.abs(y - line(i + 3)))) : Infinity);
const vee = (x) => 70 - Math.abs(x - 80) * 0.4;
const ucurve = (x) => 66 - ((x - 80) * (x - 80)) / 220;

{
  const a = findCollar(scene(vee), W, H), b = findCollar(scene(ucurve), W, H);
  check("C1 V字と、丸い襟の線を見つける(ずれ 3画素以内)", err(a, vee) <= 3 && err(b, ucurve) <= 3, err(a, vee) + " " + err(b, ucurve));
  const c = findCollar(scene(vee, { above: 110, below: 220 }), W, H);
  check("C2 明るい服(下が明るい)でも見つける", err(c, vee) <= 3 && c.sign === -1, String(err(c, vee)));
  const d = findCollar(scene(vee, { noise: 10 }), W, H);
  check("C3 ざらつき(±10)があっても見つける", err(d, vee) <= 4, String(err(d, vee)));
  const e = findCollar(scene(vee, { above: 150, below: 120 }), W, H);
  check("C4 明るさの差が小さい(30)服でも見つける", err(e, vee) <= 3, String(err(e, vee)));
}
{
  const flat = findCollar(scene(() => 999), W, H);
  check("C5 境目の無い画像では、見つからない", !flat.found && flat.ys === null, JSON.stringify(flat));
  let n = 0, t = 0;
  for (let s = 1; s <= 10; s++) {
    if (findCollar(scene(() => 999, { noise: 15, seed: s }), W, H).found) n++;
    if (findCollar(blur(makeTexture(s, 6, 60).render(W, H), W, H), W, H).found) t++;
  }
  check("C6 ざらつきだけ(10通り)では、見つからない", n === 0, String(n));
  check("C7 細かいまだら模様(10通り)では、ほとんど見つからない(1通りまで)", t <= 1, String(t));
}
{
  const gap = findCollar(scene(vee, { extra: (x, y, v) => (x > 60 && x < 85 ? 110 : v) }), W, H);
  const good = gap.found && gap.ys.every((y, x) => (x > 55 && x < 90) || x < 3 || x > W - 4 || Math.abs(y - vee(x)) <= 4);
  check("C8 一部(幅の 15%)が隠れていても、見つける", good, JSON.stringify([gap.found, gap.cover]));
  const two = findCollar(scene(vee, { extra: (x, y, v) => (y < 18 ? v + 25 : v) }), W, H);
  check("C9 上に弱い境目(あごの影など)があっても、はっきりした方を選ぶ", err(two, vee) <= 3, String(err(two, vee)));
}
{
  const F = { w: 1280, h: 720 }, b = twoBoxes(makeFace({ frame: F, top: 60, h: 220, w: 165 }), F.w, F.h), a = collarArea(b.neck);
  const chin = 280;
  check("C10 探す範囲: あごの少し下から、顔の高さの 0.7倍まで。幅は顔の幅", Math.abs(a.y - (chin + 220 * COLLAR.top)) < 1 && Math.abs(a.y + a.h - (chin + 220 * COLLAR.bottom)) < 1 && Math.abs(a.w - 165) < 1 && Math.abs(a.x + a.w / 2 - 640) < 1, JSON.stringify(a));
  check("C11 首の枠が無い時は、範囲なし。小さすぎる画像は、見つからない", collarArea(null) === null && !findCollar(new Float32Array(100), 10, 10).found);
  const p = [10, 10, 10], q = smoothLine(p, [12, 12, 12]), far = smoothLine(p, [40, 40, 40]);
  check("C12 線は、なめらかにつなぐ。大きく変わった時は、すぐ移る", q[0] === 11 && far[0] === 40 && smoothLine(p, null) === null);
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
