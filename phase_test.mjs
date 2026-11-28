// phase_test.mjs — 局所位相(Riesz)の手法の試験(作り物の模様)。  実行: node phase_test.mjs
import { riesz, phaseStep, createPhase } from "./phase.mjs";
import { blur } from "./track.mjs";
import { makeTexture } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const one = (a) => (a.ok ? a.bpm.toFixed(2) : a.reason);
const info = (a) => "今の判定 " + one(a) + " / 平均 " + one(a.avg) + (a.reference ? " 参考" : "");
const W = 100, H = 60, all = () => true;

{
  // 波長 4 画素の縞を、右へ 0.1 画素、下の縞は下へ 0.1 画素
  const k = Math.PI / 2, stripe = (dx, dy, vertical) => Float32Array.from({ length: 40 * 40 }, (_, i) => 50 * Math.cos(k * (vertical ? Math.floor(i / 40) - dy : (i % 40) - dx) + 0.3));
  const mean = (a, b) => {
    let x = 0, y = 0, w = 0;
    for (let py = 5; py < 35; py++) for (let px = 5; px < 35; px++) { const s = phaseStep(b, a, py * 40 + px); x += s.weight * s.x; y += s.weight * s.y; w += s.weight; }
    return [x / w, y / w];
  };
  const right = mean(riesz(stripe(0, 0, false), 40, 40), riesz(stripe(0.1, 0, false), 40, 40));
  const down = mean(riesz(stripe(0, 0, true), 40, 40), riesz(stripe(0, 0.1, true), 40, 40));
  check("F1 位相の変化 = 波の数 × 動き。右と下への動きは正(縦の縞・横の縞)", Math.abs(right[0] - k * 0.1) < 0.01 && Math.abs(right[1]) < 0.01 && Math.abs(down[1] - k * 0.1) < 0.01 && Math.abs(down[0]) < 0.01, JSON.stringify([right, down].map((v) => v.map((n) => n.toFixed(3)))));
  const bright = mean(riesz(stripe(0, 0, false), 40, 40), riesz(Float32Array.from(stripe(0, 0, false), (v) => v * 1.3), 40, 40));
  check("F2 模様の濃さが変わるだけでは、位相は変わらない", Math.abs(bright[0]) < 1e-4 && Math.abs(bright[1]) < 1e-4, JSON.stringify(bright));
}
{
  const p = createPhase(W, H, (x, y) => x < 48 && y < 32), none = createPhase(W, H, () => false);
  check("F3 使ってよい場所の区画だけを対象にする。ない時は、使えない", p.total > 20 && p.total < createPhase(W, H, all).total && p.usable && none.total === 0 && !none.usable, String(p.total));
}

function run({ sec = 60, fps = 15, motion = () => 0, side = () => 0, noise = 3, seed = 1, gain = () => 1, offset = () => 0, away = () => false, amp = 60 } = {}) {
  const tex = makeTexture(7 + seed, 6, amp), p = createPhase(W, H, all);
  for (let k = 0; k < sec * fps; k++) {
    const t = k / fps;
    p.add(t, blur(tex.render(W, H, { dx: side(t), dy: motion(t), noise, seed: seed * 100000 + k + 1, gain: gain(t), offset: offset(t) }), W, H), away(t));
  }
  return p.result();
}
const wave = (bpm, a) => (t) => a * Math.sin((2 * Math.PI * bpm * t) / 60);
const right = (a, bpm) => a.ok && Math.abs(a.bpm - bpm) <= 1;
{
  const a = run({ sec: 40, motion: wave(12, 0.3) });
  check("F4 画像から通しで: 12 回/分(縦 0.3 画素)を、±1 で当てる(2つの判定)", right(a, 12) && right(a.avg, 12) && a.wave.length > 380, info(a) + " 区画 " + a.pixels.used + "/" + a.pixels.total);
  const b = run({ sec: 40, side: wave(21, 0.3) });
  check("F5 横の動き 21 回/分も当てる", right(b, 21) && right(b.avg, 21), info(b));
}
{
  const bad = [];
  for (let s = 1; s <= 5; s++) { const a = run({ motion: wave(18, 0.1), seed: s }); if (!right(a, 18) || !right(a.avg, 18)) bad.push(s + ": " + info(a)); }
  check("F6 小さい動き(0.1 画素)の 18 回/分(5通り)を当てる(失敗は1回まで)", bad.length <= 1, bad.join(" | "));
}
{
  const given = [];
  for (let s = 1; s <= 20; s++) { const a = run({ seed: 20 + s }); if (a.ok || a.avg.ok) given.push(s + ": " + info(a)); }
  check("F7 動きがなく、ざらつきだけ(20通り)では、回数を出さない(2つの判定を合わせて1回まで)", given.length <= 1, given.join(" | "));
}
{
  const given = [];
  for (let s = 1; s <= 5; s++) for (const kind of ["gain", "offset"]) { const a = run({ seed: 50 + s, [kind]: kind === "gain" ? (t) => 1 + wave(15, 0.01)(t) : wave(15, 3) }); if (a.ok || a.avg.ok) given.push(kind + s + ": " + info(a)); }
  check("F8 明るさだけが周期的に変わる(割合で 1%、足し算で 3。各5通り)では、回数を出さない(1回まで)", given.length <= 1, given.join(" | "));
}
{
  const a = run({ sec: 40, motion: wave(12, 0.3), away: () => true });
  check("F9 ずっと顔がずれている時は、参考(回数は出さない)", !a.ok && a.reference && a.quality.unfiltered && !a.avg.ok && a.avg.reference, info(a));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
