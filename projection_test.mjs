// projection_test.mjs — 「縦の射影と相関」の試験(作り物の模様)。  実行: node projection_test.mjs
import { PROJ, profileShift, createProjection } from "./projection.mjs";
import { blur } from "./track.mjs";
import { makeTexture } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const info = (a) => (a.avg?.ok ? a.avg.bpm.toFixed(2) + " 回/分" : "出さない: " + (a.avg?.reason ?? a.reason));
const W = 150, H = 70, all = () => true;

{
  const f = (y) => 100 + 30 * Math.sin(y / 3) + 12 * Math.sin(y / 1.7 + 1), ref = Float64Array.from({ length: 60 }, (_, y) => f(y));
  const got = [0.3, -0.7, 1.4, 2.6].map((d) => profileShift(Float64Array.from({ length: 60 }, (_, y) => f(y - d)), ref).d);
  check("J1 下へのずれ(0.3、-0.7、1.4、2.6 画素)を、±0.15 で求める(下がプラス)", got.every((v, i) => Math.abs(v - [0.3, -0.7, 1.4, 2.6][i]) < 0.15), got.map((v) => v.toFixed(2)).join(" "));
  const bright = profileShift(Float64Array.from(ref, (v) => v * 1.2 + 15), ref);
  check("J2 明るさが掛け算と足し算で変わるだけでは、ずれは 0", Math.abs(bright.d) < 0.02 && bright.corr > 0.999, JSON.stringify(bright));
  check("J3 探す範囲を超えるずれは、端の印が付く", profileShift(Float64Array.from({ length: 60 }, (_, y) => f(y - 6)), ref, 2).edge === true);
}
{
  const p = createProjection(W, H, all), none = createProjection(W, H, () => false), upper = createProjection(W, H, (x, y) => y < 10);
  check("J4 使ってよい場所がない、または行が少なすぎる時は、使えない", p.usable && p.total === PROJ.strips && !none.usable && !upper.usable, String(p.total));
}
function run({ sec = 15, fps = 12, motion = () => 0, noise = 3, seed = 1, away = () => false, gain = () => 1 } = {}) {
  const tex = makeTexture(7 + seed, 6, 60), p = createProjection(W, H, all);
  for (let k = 0; k < sec * fps; k++) {
    const t = k / fps;
    p.add(t, blur(tex.render(W, H, { dy: motion(t), noise, gain: gain(t), seed: seed * 100000 + k + 1 }), W, H), away(t));
  }
  return p.result();
}
const breathe = (bpm, a) => (t) => a * Math.sin((2 * Math.PI * bpm * t) / 60);
{
  // 胸骨上窩のような狭い枠(24×24)が、V字の襟の線で半分ほど欠けた形
  const w = 52, h = 52, accept = (x, y) => x >= 14 && x < 38 && y >= 14 && y < 14 + 24 * (0.7 - 0.4 * Math.abs((x - 14) / 24 - 0.5) * 2);
  const tex = makeTexture(8, 6, 60), p = createProjection(w, h, accept);
  for (let k = 0; k < 180; k++) p.add(k / 12, blur(tex.render(w, h, { dy: breathe(15, 0.3)(k / 12), noise: 3, seed: 100001 + k }), w, h), false);
  const a = p.result();
  check("J9 襟の線で欠けた狭い枠でも使えて、15 回/分を当てる", p.usable && a.avg.ok && Math.abs(a.avg.bpm - 15) <= 1, p.total + " 本 " + info(a));
}
{
  const a = run({ motion: breathe(15, 0.3) });
  check("J5 画像から通しで: 15 回/分(0.3 画素)を、±1 で当てる", a.avg.ok && Math.abs(a.avg.bpm - 15) <= 1, info(a));
}
{
  const a = run({ motion: (t) => 0.6 * t + breathe(15, 0.3)(t) });   // 15秒で 9画素、ゆっくり下がりながら呼吸
  check("J6 ゆっくり大きく下がっても(15秒で 9画素)、基準を取り直して、15 回/分を当てる", a.avg.ok && Math.abs(a.avg.bpm - 15) <= 1, info(a));
}
{
  const given = [];
  for (let s = 1; s <= 10; s++) { const a = run({ seed: 20 + s }); if (a.avg.ok) given.push(a.avg.bpm.toFixed(1)); }
  check("J7 動きがなく、ざらつきだけ(10通り)では、回数を出さない(1回まで)", given.length <= 1, given.join(" "));
}
{
  const a = run({ motion: breathe(15, 0.3), away: () => true });
  check("J8 ずっと顔がずれている時は、回数を出さない", !a.ok && !a.avg.ok && a.reference, info(a));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
