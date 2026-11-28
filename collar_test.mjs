// collar_test.mjs — 作り物の画像で、襟の線の検出を確かめる。  実行: node collar_test.mjs
import { COLLAR, SKIN, collarArea, findCollar, findCollarWithSkin, skinReference, skinMap, collarText, shareAbove, shareText, smoothLine } from "./collar.mjs";
import { twoBoxes } from "./guide.mjs";
import { blur, toGray } from "./track.mjs";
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
// ---- 肌の色も使う ----
const SKINC = [200, 150, 125], BLUE = [50, 60, 90], BEIGE = [165, 125, 105], GRAY = [180, 180, 180];
const dim = (c, k) => c.map((v) => v * k);
// color(x, y) で色を決めた画像
function rgbScene(color, noise = 3, seed = 1) {
  const d = new Uint8ClampedArray(W * H * 4), r = rand(seed);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = color(x, y), n = (r() - 0.5) * 2 * noise, p = (y * W + x) * 4; d[p] = c[0] + n; d[p + 1] = c[1] + n; d[p + 2] = c[2] + n; d[p + 3] = 255; }
  return d;
}
const ref = skinReference([rgbScene(() => SKINC), rgbScene(() => dim(SKINC, 0.8))]);
const run = (color, r = ref) => { const d = rgbScene(color); return findCollarWithSkin(blur(toGray(d, W, H), W, H), r && skinMap(d, W, H, r), W, H); };
{
  check("S1 顔の画素から、肌の色の見本が作れる。暗すぎる画素だけでは作れない", ref && Math.abs(ref.r - 200 / 475) < 0.01 && ref.tol >= SKIN.tolMin && ref.tol <= SKIN.tolMax && skinReference([rgbScene(() => [5, 5, 5], 0)]) === null, JSON.stringify(ref));
  check("S1b 灰色に近い色(白黒の映像など)は、肌の見本にしない", skinReference([rgbScene(() => GRAY)]) === null);
  const m = skinMap(rgbScene((x) => (x < 40 ? SKINC : x < 80 ? dim(SKINC, 0.45) : x < 120 ? BLUE : GRAY), 0), W, H, ref);
  const at = (x) => m[50 * W + x];
  check("S2 影で暗い肌も肌の色。青い服や灰色は違う", at(20) > 0.9 && at(60) > 0.9 && at(100) < 0.1 && at(140) < 0.1, [at(20), at(60), at(100), at(140)].join(" "));
}
{
  const a = run((x, y) => (y < vee(x) ? SKINC : BLUE));
  check("S3 上が肌、下が青い服: 肌色の線を見つける", a.mode === "skin" && err(a, vee) <= 3 && a.above > 0.95 && a.below < 0.05, JSON.stringify([a.mode, err(a, vee), a.above, a.below]));
  // あごの影(肌の中の、強い明るさの境目)があっても、襟の線を選ぶ
  const shadow = (x, y) => (y < vee(x) ? (y < 18 ? dim(SKINC, 0.4) : SKINC) : [120, 140, 190]);
  const b = run(shadow), plain = findCollar(blur(toGray(rgbScene(shadow), W, H), W, H), W, H);
  check("S4 あごの影の方が強くても、肌色の条件で、襟の線を選ぶ(明るさだけだと、影を選ぶ)", b.mode === "skin" && err(b, vee) <= 3 && err(plain, vee) > 10, JSON.stringify([b.mode, err(b, vee), err(plain, vee)]));
  const same = run((x, y) => (y < vee(x) ? SKINC : [120, 175, 150]));
  check("S5 服と肌の明るさが同じでも、色が違えば見つける", same.mode === "skin" && err(same, vee) <= 3, JSON.stringify([same.mode, err(same, vee)]));
  const dark = run((x, y) => (y < vee(x) ? dim(SKINC, 0.5) : BLUE));
  check("S6 首が影で暗くても、見つける", dark.mode === "skin" && err(dark, vee) <= 3, JSON.stringify([dark.mode, err(dark, vee)]));
  const bg = run((x, y) => (y < vee(x) ? GRAY : BLUE));
  check("S7 上が肌の色でない境目は、参考(点線)にして、理由を言う", bg.found && !bg.sure && bg.mode === "guess" && bg.why.some((t) => /上の肌が少ない/.test(t)), JSON.stringify([bg.mode, bg.why]));
  const beige = run((x, y) => (y < vee(x) ? SKINC : BEIGE));
  check("S8 肌に近い色の服: 明るさの線に切り替え、「similar」とする", beige.mode === "similar" && err(beige, vee) <= 3 && beige.below > 0.7, JSON.stringify([beige.mode, err(beige, vee), beige.below]));
  const all = run(() => SKINC), flatNr = run(() => GRAY, null);
  check("S9 境目が無くても、参考の線は出す(肌だけ、見本なし)", all.found && !all.sure && all.ys.length === W && all.why.length > 0 && flatNr.found && !flatNr.sure && flatNr.above === null, JSON.stringify([all.why, flatNr.why]));
  check("S9b 条件に合う線は sure = true", a.sure && same.sure && dark.sure);
  const nr = run((x, y) => (y < vee(x) ? GRAY : BLUE), null);
  check("S10 肌の見本が無い時は、明るさだけで探して「noref」とする", nr.mode === "noref" && err(nr, vee) <= 3, nr.mode);
  check("S11 画面の文", /探せません/.test(collarText(null)) && /線の上の肌 90% \/ 下の肌 5%/.test(collarText({ mode: "skin", above: 0.9, below: 0.05 })) && /下も肌の色/.test(collarText({ mode: "similar", above: 0.9, below: 0.9 })) && /見本が取れない/.test(collarText({ mode: "noref", above: null, below: null })) && /参考\(点線/.test(collarText({ mode: "guess", above: 0.2, below: 0.1, why: ["理由A", "理由B"] })) && /理由A、理由B/.test(collarText({ mode: "guess", above: null, below: null, why: ["理由A", "理由B"] })));
}
// ---- 枠の肌の割合(線より上の面積) ----
{
  const flat = (y) => [{ x: 0, y }, { x: 100, y }, { x: 200, y }], box = { x: 50, y: 100, w: 60, h: 40 };
  const near = (a, b, t = 0.01) => Math.abs(a - b) <= t;
  check("P1 水平の線: 真ん中 = 50%、4分の1 = 25%、枠より上 = 0%、枠より下 = 100%", near(shareAbove(box, flat(120)), 0.5) && near(shareAbove(box, flat(110)), 0.25) && shareAbove(box, flat(60)) === 0 && shareAbove(box, flat(300)) === 1);
  const slope = [{ x: 50, y: 100 }, { x: 110, y: 140 }];
  check("P2 斜めの線(角から角) = 50%", near(shareAbove(box, slope), 0.5), String(shareAbove(box, slope)));
  const vline = Array.from({ length: 121 }, (_, i) => ({ x: 20 + i, y: 140 - Math.abs(20 + i - 80) * (2 / 3) }));
  check("P3 V字の線: 面積どおり(75%)", near(shareAbove(box, vline), 0.75, 0.02), String(shareAbove(box, vline)));
  const short = [{ x: 70, y: 110 }, { x: 90, y: 130 }];
  check("P4 線が枠より狭い所は、端の高さを使う", near(shareAbove(box, short), (0.25 * 20 + 0.5 * 20 + 0.75 * 20) / 60), String(shareAbove(box, short)));
  check("P5 線や枠が無い時は null。文は「—」。点線の時は「参考」", shareAbove(box, null) === null && shareAbove(box, []) === null && shareAbove(null, flat(1)) === null && shareText(null, true) === "—" && shareText(0.924, true) === "92%" && shareText(0.45, false) === "45%(参考)");
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
