// shoulder_near_test.mjs — 肩の点から、あごの上(同じ幅)までの高さの線を探し、中間に一番近い線を使う試験(作り物の絵)。  実行: node shoulder_near_test.mjs
import { shoulderTarget, nearBox, findNear } from "./shoulder_near.mjs";
import { searchBox, findSide, holdBands, SIDES } from "./shoulder.mjs";
import { blur } from "./track.mjs";
import { rand } from "./test_images.mjs";
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const W = 640, H = 480, face = { chin: { x: 320, y: 233 }, ux: 0, uy: 1, fh: 160, fw: 120 };
// 肩の線: 首の外は 0.3 の傾き、あごから 150 画素より外は急に下がる腕
const truth = (x) => { const d = Math.abs(x - 320); return 270 + Math.max(0, d - 60) * 0.3 + Math.max(0, d - 150) * 3; };
const point = (side, more = {}) => ({ side, sure: true, x: 320 + SIDES[side] * 115, y: 2 * truth(435) - 233, ...more });
const maskOf = (line) => { const w = 256, h = 144, data = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = ((j + 0.5) * H) / h >= line(((i + 0.5) * W) / w) ? 0.95 : 0.05; return { data, w, h }; };
// extra: [[肩の線からの高さの差, 明るさの差]] の線(下へ行くほど暗くなる段)を足す
const grayOf = (box, contrast, extra = [], seed = 3) => { const n = rand(seed), g = new Float32Array(box.w * box.h); for (let j = 0; j < box.h; j++) for (let i = 0; i < box.w; i++) g[j * box.w + i] = 150 - (box.y + j >= truth(box.x + i) ? contrast : 0) - extra.reduce((s, [d, c]) => s + (box.y + j >= truth(box.x + i) + d ? c : 0), 0) + (n() * 2 - 1) * 2; return blur(g, box.w, box.h); };
const run = (side, { line = truth, contrast = 80, shift = 0, extra = [] } = {}) => { const t = shoulderTarget(point(side, { y: point(side).y + 2 * shift }), face), box = nearBox(t, face, W, H); return findNear(maskOf(line), grayOf(box, contrast, extra), box, t, face, W, H); };
const off = (r) => Math.max(...r.points.filter((p) => Math.abs(p.x - 320) <= 150).map((p) => Math.abs(p.y - truth(p.x))));   // 腕へ折れる角より外は、高さが急に変わるので、ずれを見ない(N8 で見る)

const t = shoulderTarget(point("left"), face);
check("N1 目安の横は肩の点のまま、高さは肩の点とあごの中間", t.x === 435 && Math.abs(t.y - truth(435)) < 1e-9, JSON.stringify(t));
check("N1b 探す高さは、肩の点から、あごを通り、同じ幅だけ上まで", t.bottom === 340 && t.top === 233 - (340 - 233), JSON.stringify(t));
check("N2 自信が低い点、内側すぎる点は使わない", [{ sure: false }, { x: 340 }].every((m) => shoulderTarget(point("left", m), face) === null) && shoulderTarget(undefined, face) === null);
for (const side of ["right", "left"]) { const r = run(side); check("N3 " + side + ": 切り分けが正しい時は、実線で、ずれ 3 画素以内", r.sure && r.band.posed && off(r) <= 3, off(r).toFixed(1) + " 点 " + r.points.length); }
for (const shift of [-15, 15]) { const r = run("left", { shift }); check("N4 中間の高さが " + shift + " 画素ずれていても、境目に合う", r.sure && off(r) <= 3, off(r).toFixed(1)); }
{
  const wrong = (x) => truth(x) - 60, box = searchBox(face, "left", W, H), old = findSide(maskOf(wrong), grayOf(box, 80), box, W, H), r = run("left", { line: wrong });
  check("N5 切り分けが 60 画素上に間違えた時、今までの方法は間違い、新しい方法は境目に合う(参考の点線)", off(old) > 40 && off(r) <= 3 && !r.sure, "今まで " + off(old).toFixed(1) + " / 新しい " + off(r).toFixed(1));
  const low = run("left", { line: (x) => truth(x) + 70 });
  check("N6 切り分けが 70 画素下に間違えた時も、境目に合う", off(low) <= 3 && !low.sure, off(low).toFixed(1));
  const none = run("left", { line: wrong, contrast: 0 });
  check("N7 境目が無い時は、中間の高さの線を参考で出す", !none.sure && none.lines === 0 && /中間/.test(none.why) && Math.abs(none.points.reduce((a, b) => (Math.abs(b.x - 435) < Math.abs(a.x - 435) ? b : a)).y - truth(435)) < 2, none.why);
}
{
  const two = run("left", { extra: [[-28, 80], [30, 80]] });
  check("N11 範囲の中に線が3本ある時は、中間に一番近い線を使う", two.lines === 3 && off(two) <= 3, two.lines + " 本 " + off(two).toFixed(1));
  const up = run("left", { extra: [[-28, 80], [30, 80]], shift: -12 });
  check("N12 もっと強い線が離れてあっても、中間に近い線を使う", off(run("left", { contrast: 40, extra: [[-28, 90]] })) <= 3 && off(up) <= 3, off(up).toFixed(1));
  const outside = run("left", { contrast: 0, extra: [[-172, 80], [62, 80]] });
  check("N13 範囲より上、肩の点より下の線は使わない", outside.lines === 0 && /中間/.test(outside.why), outside.lines + " " + outside.why);
  const fold = run("left", { extra: [[-14, 12]], shift: -8 });
  check("N14 一番強い線の3割より弱い線(しわなど)は、近くても使わない", off(fold) <= 3, off(fold).toFixed(1) + " / " + fold.lines + " 本");
}
for (const side of ["right", "left"]) {
  const xs = run(side).band.line.map((p) => SIDES[side] * (p.x - 320));   // あごから外側への距離。肩の点は 115、帯の幅は 120 × 0.35 = 42
  check("N8 " + side + ": 帯は、肩の点より内側だけ(外側の端が肩の点、内側へ顔の幅の 0.35 倍)", Math.max(...xs) <= 115 && Math.max(...xs) >= 110 && Math.min(...xs) >= 72 && Math.min(...xs) <= 78, Math.min(...xs) + "〜" + Math.max(...xs) + " 列 " + xs.length);
}
// 顔を前に出して、あごが下がった時(肩の線と肩の点は同じ高さのまま)
for (const [name, y] of [["肩の線より 20 画素下", 306], ["肩の点とほぼ同じ", 335], ["肩の点より下", 350]]) {
  const f = { ...face, chin: { x: 320, y } }, g = shoulderTarget(point("left"), f), box = nearBox(g, f, W, H), r = findNear(maskOf(truth), grayOf(box, 80), box, g, f, W, H);
  check("N15 あごが" + name + "でも、肩の線に合う", r.sure && off(r) <= 3, "範囲 " + g.top.toFixed(0) + "〜" + g.bottom.toFixed(0) + " ずれ " + off(r).toFixed(1));
}
for (const [name, y, h] of [["上", 60, H], ["下", 340, 344]]) {
  const f = { ...face, chin: { x: 320, y: y - 50 } }, g = shoulderTarget(point("left", { y }), f), box = nearBox(g, f, W, h), r = findNear(maskOf(truth), grayOf(box, 80), box, g, f, W, h);
  check("N16 範囲が画面の" + name + "の端にかかっても、止まらない", !!r, JSON.stringify(box));
}
{
  const g = shoulderTarget(point("left"), face), box = nearBox(g, face, W, H), m = maskOf(truth);
  for (let j = 0; j < m.h; j++) if (((j + 0.5) * H) / m.h < 200) for (let i = 0; i < m.w; i++) m.data[j * m.w + i] = 0.95;   // 上の方に髪
  const r = findNear(m, grayOf(box, 80), box, g, face, W, H);
  check("N17 範囲の上の方に髪があっても、肩の線は実線", r.sure && off(r) <= 3, r.why);
}
check("N9 画面の外の肩では、探さない", nearBox({ side: "left", x: 650, y: 300 }, face, W, H) === null && nearBox({ side: "left", x: 435, y: 500 }, face, W, H) === null);
{
  const old = { sure: true, id: 1 }, ref = { sure: false, posed: true, id: 2 }, good = { sure: true, posed: true, id: 3 }, next = (fixed, band) => holdBands({ left: fixed }, { left: { band } }, true).left.id;
  check("N10 固定中は、肩の点で決めた帯を優先し、今までの方法の帯には戻さない", next(old, ref) === 2 && next(ref, good) === 3 && next(ref, old) === 2 && next(good, { ...good, id: 4 }) === 3);
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
