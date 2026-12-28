// breath_test.mjs — 作り物の「点の動き」で、回数の計算を確かめる。  実行: node breath_test.mjs
import { waveScore, scoreText, BR, analyze, tapRate, toCsv, bandpass } from "./breath.mjs";
import { createTracker, blur } from "./track.mjs";
import { makeTexture, rand } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
const info = (a) => (a.ok ? a.bpm.toFixed(2) + " 回/分" : "出さない: " + a.reason) + " 山" + a.quality.peak.toFixed(2) + " そろい" + a.quality.agree.toFixed(2);

// 30点の動き。breath(t): 呼吸の動き(画素)。breathing の割合の点だけが、呼吸で動く
function make({ seed = 1, sec = 60, N = 30, bpm = 15, amp = 0.15, noise = 0.05, pulse = 0, breathing = 0.7, walk = 0, shared = null, jitter = true, drift = 0 } = {}) {
  const r = rand(seed), samples = [];
  const gx = Array.from({ length: N }, () => (r() - 0.5) * 0.8), gy = Array.from({ length: N }, (_, i) => (i < N * breathing ? (0.5 + r() * 0.5) * (r() < 0.15 ? -1 : 1) : 0));
  const wx = new Array(N).fill(0), wy = new Array(N).fill(0);
  for (let t = 0; t < sec; t += (1 / 30) * (jitter ? 0.6 + r() * 0.8 : 1)) {
    const b = shared ? shared(t) : bpm ? amp * Math.sin((2 * Math.PI * bpm * t) / 60) : 0;
    const p = pulse * Math.sin(2 * Math.PI * 1.2 * t);
    const x = [], y = [];
    for (let i = 0; i < N; i++) {
      wx[i] += walk * gauss(r); wy[i] += walk * gauss(r);
      x.push(gx[i] * b + p * 0.5 + wx[i] + noise * gauss(r) + drift * t);
      y.push(gy[i] * b + p + wy[i] + noise * gauss(r) + drift * t);
    }
    samples.push({ t, x, y, ok: new Array(N).fill(1), moved: false });
  }
  return samples;
}

for (const bpm of [8, 15, 22, 30]) {
  const a = analyze(make({ seed: bpm, bpm, pulse: 0.1, drift: 0.005 }));
  check(`B1 ${bpm} 回/分(脈・雑音・ゆっくりした流れ つき)を、±1 で当てる`, a.ok && Math.abs(a.bpm - bpm) <= 1, info(a));
}
{
  const a = analyze(make({ seed: 4, bpm: 14, amp: 0.05, noise: 0.05 }));
  check("B2 小さい動き(0.05 画素)でも、14 回/分を当てる", a.ok && Math.abs(a.bpm - 14) <= 1, info(a));
}
{
  // 実際の呼吸に近い、周期と深さが、ばらつく波(±25%)
  const bad = [];
  for (let s = 1; s <= 12; s++) {
    const r = rand(500 + s), path = [];
    let ph = 0, f = 0.25, amp = 0.15;
    for (let k = 0; k < 700; k++) {
      const next = ph + (2 * Math.PI * f) / 10;
      if (Math.sin(ph) < 0 && Math.sin(next) >= 0) { f = 0.25 * (1 + (r() - 0.5) * 0.5); amp = 0.15 * (0.6 + 0.8 * r()); }
      ph = next; path.push(amp * Math.sin(ph) + 0.25 * amp * Math.sin(2 * ph));
    }
    const a = analyze(make({ seed: 400 + s, shared: (t) => path[Math.floor(t * 10)] }));
    if (!a.ok || Math.abs(a.bpm - 15) > 2) bad.push(s + ": " + info(a));
  }
  check("B17 周期と深さが、ばらつく呼吸(12通り)を、15±2 回/分で当てる(失敗は1回まで)", bad.length <= 1, bad.join(" / "));
}
{
  let given = [];
  for (let s = 1; s <= 20; s++) { const a = analyze(make({ seed: 100 + s, bpm: 0 })); if (a.ok) given.push(s + ":" + a.bpm.toFixed(1)); }
  check("B3 雑音だけ(20通り)では、一度も回数を出さない", given.length === 0, given.join(" "));
}
{
  let given = [];
  for (let s = 1; s <= 20; s++) { const a = analyze(make({ seed: 200 + s, bpm: 0, walk: 0.03 })); if (a.ok) given.push(s + ":" + a.bpm.toFixed(1)); }
  // 前半と後半の確認を判定から外したので、まれに合格が出る(利用者の希望。2026-11-29)
  check("B4 点がばらばらに、ふらふら動く(20通り)では、ほとんど合格を出さない(1回まで)", given.length <= 1, given.length + " 回 " + given.join(" "));
}
{
  // すべての点が、同じ不規則な動き(頭が、でたらめに揺れる)
  let given = [];
  for (let s = 1; s <= 20; s++) {
    const r = rand(300 + s); let v = 0, p = 0; const path = [];
    for (let k = 0; k < 700; k++) { v = v * 0.7 + gauss(r) * 0.06; p = p * 0.97 + v; path.push(p); }
    const a = analyze(make({ seed: 300 + s, shared: (t) => path[Math.floor(t * 10)] }));
    if (a.ok) given.push(s + ":" + a.bpm.toFixed(1));
  }
  check("B5 全部の点が、同じ不規則な揺れ(20通り)でも、ほとんど回数を出さない(2回まで)", given.length <= 2, given.length + " 回: " + given.join(" "));
}
{
  const still = make({ bpm: 0, noise: 0 });
  const a = analyze(still);
  check("B6 まったく動かない時は、回数を出さない", !a.ok && a.reason === "none", info(a));
}
{
  const a = analyze(make({ sec: 10 }));
  check("B7 10秒では、短すぎて、回数を出さない(波は作る)", !a.ok && a.reason === "short" && a.wave.length > 80, info(a));
}
for (const bpm of [8, 12, 18]) {
  const a = analyze(make({ seed: bpm, sec: 15, bpm, pulse: 0.1 }));
  check(`B7b 15秒の測定で、${bpm} 回/分を ±2 で当てる`, a.ok && Math.abs(a.bpm - bpm) <= 2, info(a));
}
{
  // 20〜22秒に、大きな動き(段差 5 画素)
  const s = make({ seed: 9, bpm: 18 });
  for (const f of s) { if (f.t >= 20) { f.y = f.y.map((v) => v + 5); f.x = f.x.map((v) => v - 3); } if (f.t >= 20 && f.t < 20.1) f.moved = true; }
  const a = analyze(s);
  check("B8 一度の大きな動きは、取り除いて、18 回/分を当てる", a.ok && Math.abs(a.bpm - 18) <= 1, info(a));
}
{
  const s = make({ seed: 9, bpm: 18 });
  for (const f of s) if (f.t % 6 < 2) f.moved = true;
  const a = analyze(s);
  check("B9 大きく動いた時間が多いと、回数を出さない", !a.ok && a.reason === "moved", info(a));
}
{
  const s = make({ seed: 11, shared: (t) => 0.15 * Math.sin(t < 30 ? (2 * Math.PI * 12 * t) / 60 : (2 * Math.PI * 24 * t) / 60) });
  const a = analyze(s);
  check("B10 前半 12・後半 24 回/分のように大きく変わる時は、山がはっきりせず、判定にならない", !a.ok, info(a));
}
{
  const s = make({ seed: 12, bpm: 16 });
  for (const f of s) for (let i = 0; i < 6; i++) { f.ok[i] = 0; f.y[i] = 999; }
  const a = analyze(s);
  check("B11 見失った点は、使わない", a.ok && Math.abs(a.bpm - 16) <= 1, info(a));
}
{
  // 画像 → 追跡 → 回数、を、通しで(縦に 0.3 画素、12 回/分。ざらつき つき)
  const tex = makeTexture(), W = 200, H = 160, samples = [];
  let tr = null;
  for (let k = 0; k < 40 * 15; k++) {
    const t = k / 15;
    const img = blur(tex.render(W, H, { dy: 0.3 * Math.sin((2 * Math.PI * 12 * t) / 60), noise: 3, seed: k + 1 }), W, H);
    if (!tr) tr = createTracker(img, W, H);
    samples.push({ t, ...tr.update(img) });
  }
  const a = analyze(samples);
  check("B12 画像から通しで: 12 回/分を、±1 で当てる", a.ok && Math.abs(a.bpm - 12) <= 1, info(a));
}
{
  const n = 600, v = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 0.25 * i) / 10) + Math.sin((2 * Math.PI * 1.2 * i) / 10));
  const b = bandpass(v);
  const err = Math.max(...b.map((x, i) => Math.abs(x - Math.sin((2 * Math.PI * 0.25 * i) / 10))));
  check("B13 範囲の外の速さ(脈 72/分)は、波から除かれる", err < 0.05, err.toFixed(4));
}
{
  const s = make({ seed: 9, bpm: 18 });
  for (const f of s) f.ok = f.ok.map((v, i) => (i === 0 ? 1 : 0));   // 追えた点が1個だけ(動きは、横と縦の2本)
  const a = analyze(s);
  check("B18 はっきりした動きが足りない時も、参考の波を作る(回数は出さない)", !a.ok && a.bpm === null && a.reference && a.quality.used < 4 && a.quality.tracked === 1 && a.wave.length > 500 && a.wave.some((v) => Math.abs(v) > 0.01), info(a) + " 本数" + a.quality.used);
}
{
  const still = analyze(make({ bpm: 0, noise: 0 }));
  const s = make({ seed: 9, bpm: 18 }); for (const f of s) f.ok = f.ok.map(() => 0);
  const lost = analyze(s);
  check("B19 まったく動かない時、全部の点を見失った時は、波を作らない", still.wave.length === 0 && !still.reference && still.quality.tracked === 30 && lost.wave.length === 0 && lost.quality.tracked === 0, info(still) + " / " + info(lost));
  const good = analyze(make({ seed: 9, bpm: 18 }));
  check("B20 条件に合う波は、参考ではない", good.ok && !good.reference, info(good));
}
{
  const s = make({ seed: 9, bpm: 18 });
  for (const f of s) { f.moved = true; f.away = true; }
  const a = analyze(s);
  check("B21 全部の区間が除かれる時は、除かずに計算した参考の波を作る(回数は出さない)。内訳も出る", !a.ok && a.bpm === null && a.reason === "moved" && a.reference && a.quality.unfiltered && a.wave.length > 500 && a.wave.some((v) => Math.abs(v) > 0.1) && a.quality.moved === 1 && a.quality.causes.away === 1 && a.quality.causes.jumped === 0, info(a));
}
{
  const s = make({ seed: 9, bpm: 18 });
  let next = 0.5;
  for (const f of s) if (f.t >= next) { f.moved = true; f.jumped = true; next += 1.5; }
  const a = analyze(s);
  check("B22 1.5秒に1コマの飛びでも、前後1秒を除くので、全部が除かれる(内訳は小さい割合)", a.quality.moved > 0.99 && a.quality.causes.jumped < 0.05 && a.quality.causes.jumped > 0 && a.quality.causes.away === 0 && a.reference, JSON.stringify(a.quality.causes) + " 除く " + a.quality.moved.toFixed(2));
}
{
  // 点ごとに、動きの時間がばらばらにずれる(足すと打ち消し合う)
  const bad = [];
  let combined = 0;
  for (let s = 1; s <= 10; s++) {
    const data = make({ seed: 800 + s, bpm: 0 }), r = rand(900 + s), phase = Array.from({ length: 30 }, () => r() * 2 * Math.PI);
    for (const f of data) f.y = f.y.map((v, i) => v + 0.15 * Math.sin((2 * Math.PI * 16 * f.t) / 60 + phase[i]));
    const a = analyze(data, { ...BR, average: true });
    if (!a.avg.ok || Math.abs(a.avg.bpm - 16) > 1) bad.push(s + ": " + (a.avg.reason || a.avg.bpm));
    if (a.ok) combined++;
  }
  check("B23 点ごとに時間がずれていても、スペクトルの平均では 16 回/分を当てる(10通り)", bad.length === 0, "平均の失敗 " + bad.join(" / ") + " | 波を足す判定で出た数 " + combined);
}
{
  const given = [];
  for (let s = 1; s <= 20; s++) for (const walk of [0, 0.03]) { const a = analyze(make({ seed: 950 + s, bpm: 0, walk }), { ...BR, average: true }); if (a.avg.ok) given.push(walk + "/" + s + ":" + a.avg.bpm.toFixed(1)); }
  check("B24 雑音だけ、ばらばらの揺れ(40通り)では、平均の回数を出さない(1回まで)", given.length <= 1, given.join(" "));
}
{
  const s = make({ seed: 9, bpm: 18 });
  const good = analyze(s, { ...BR, average: true }), none = analyze(s);
  for (const f of s) f.moved = true;
  const all = analyze(s, { ...BR, average: true });
  check("B25 平均の判定: 18 回/分。指定しない時は付かない。全部が除かれる時は参考(回数なし)", good.avg.ok && Math.abs(good.avg.bpm - 18) <= 1 && !good.avg.reference && none.avg === null && !all.avg.ok && all.avg.bpm === null && all.avg.reference && all.avg.reason === "moved" && all.avg.spectrum.power.length > 300, JSON.stringify([good.avg.bpm, all.avg.reason]));
}
{
  const s = make({ seed: 11, shared: (t) => 0.15 * Math.sin(t < 30 ? (2 * Math.PI * 12 * t) / 60 : (2 * Math.PI * 24 * t) / 60) });
  const a = analyze(s, { ...BR, average: true, peakMin: 0, speedMin: 0, agreeMin: 0, avgPeakMin: 0, avgSpeedMin: 0 });
  check("B26 前半と後半が違っても、それだけでは落とさない(前半・後半の回数は、参考に残る)", a.ok && a.avg.ok && Math.abs(a.quality.halfA - 12) <= 2 && Math.abs(a.quality.halfB - 24) <= 2, info(a) + " 前半 " + a.quality.halfA + " 後半 " + a.quality.halfB);
}
{
  const weak = analyze(s26(), { ...BR, average: true, peakMin: 1.1, avgPeakMin: 1.1 }), still = analyze(make({ bpm: 0, noise: 0 }), { ...BR, average: true });
  check("B27 合格でない時も、山があれば参考の回数が付く(今の判定と平均)。波がない時は付かない", !weak.ok && weak.bpm === null && Math.abs(weak.rough - 18) <= 1 && !weak.avg.ok && Math.abs(weak.avg.rough - 18) <= 1 && !still.ok && still.rough === null && still.avg.rough === null, JSON.stringify([weak.rough, weak.avg.rough, still.rough, still.avg.rough]));
}
// ---- 波形の点数 ----
{
  const good = analyze(make({ seed: 9, sec: 30, bpm: 18, noise: 0.01, jitter: false })), sg = waveScore(good);
  check("SC1 きれいな 18 回/分(30秒)は、90点以上。内訳の合計が点数", sg.total >= 90 && sg.total <= 100 && sg.total === Object.values(sg.points).reduce((a, v) => a + v, 0), JSON.stringify([sg, good.quality]));
  const bad = [1, 2, 3, 4, 5].map((s) => waveScore(analyze(make({ seed: 600 + s, sec: 30, bpm: 0 }))));
  check("SC2 呼吸がない作り物は、点数が付かない(参考の波)か、70点未満", bad.every((x) => x.total === null || x.total < 70), JSON.stringify(bad.map((x) => x.total ?? x.why)));
  const q = (o) => ({ wave: [1], duration: 30, reference: false, quality: { peak: 0.9, agree: 1, halfA: 15, halfB: 15, moved: 0, ...o } });
  check("SC3 項目ごとの点: 満点は 100。山 0.45 は周期 20点、そろい 0.5 は 15点、前後半の差 3 は 10点・5 以上は 0点、動き 12.5% は 5点", waveScore(q({})).total === 100 && waveScore(q({ peak: 0.45 })).points.peak === 20 && waveScore(q({ agree: 0.5 })).points.agree === 15 && waveScore(q({ halfB: 18 })).points.halves === 10 && waveScore(q({ halfB: 24 })).points.halves === 0 && waveScore(q({ halfA: null })).points.halves === 0 && waveScore(q({ moved: 0.125 })).points.still === 5);
  check("SC4 波がない・参考の波・短い測定には付けず、理由を出す", waveScore(null).why === "none" && waveScore({ ...q({}), reference: true }).why === "reference" && waveScore({ ...q({}), duration: 10 }).why === "short" && /^点数 —/.test(scoreText(null)) && /^点数 100 [/] 100/.test(scoreText(q({}))));
}
function s26() { return make({ seed: 9, bpm: 18 }); }
{
  const s = make({ seed: 9, sec: 30, bpm: 18 });
  const a = analyze(s, { ...BR, average: true }), plain = analyze(s), still = analyze(make({ sec: 30, bpm: 0, noise: 0 }), { ...BR, average: true });
  check("B28 正弦波フィット: 18 回/分を当てる(参考)。指定しない時は付かない。波がない時は数字なし", !a.sine.ok && Math.abs(a.sine.rough - 18) <= 1 && a.sine.r2 > 0.3 && plain.sine === null && still.sine.rough === null, JSON.stringify([a.sine.rough, still.sine]));
}
check("B14 タップ: 5秒ごと7回 → 12 回/分",tapRate([0, 5, 10, 15, 20, 25, 30]) === 12);
check("B15 タップが2回以下、または短すぎる時は、出さない", tapRate([1, 6]) === null && tapRate([1, 2, 3]) === null);
{
  const s = [{ t: 0, x: [0, 1], y: [2, 3], ok: [1, 0], moved: false }, { t: 0.5, x: [0.5, 1], y: [2, 3], ok: [1, 1], moved: true }];
  const lines = toCsv(s, [0.2]).trim().split("\n");
  check("B16 CSV: 見出し + コマの数。タップは、直後のコマに付く", lines.length === 3 && lines[0] === "time_s,moved,tap,x0,y0,ok0,x1,y1,ok1" && lines[2].startsWith("0.500,1,1,"), lines.join(" | "));
}
{
  // 40回より速い呼吸は、回数を出さず「速い」の印。15秒の測定で
  const run = (bpm, seed = 3) => analyze(make({ seed, sec: 15, bpm, drift: 0.005 }), { ...BR, average: true });
  const over = [45, 50, 55].map((v) => run(v)), under = [8, 15, 30, 38].map((v) => run(v)), still = [1, 2, 3, 4, 5].map((s) => run(0, s));
  check("B30 45、50、55 回/分は、3つの判定に「速い」の印が付く", over.every((a) => a.fast && a.avg.fast && a.sine.fast), JSON.stringify(over.map((a) => [a.fast, a.avg?.rough])));
  check("B31 8〜38 回/分と、呼吸のない揺れには、印が付かない", [...under, ...still].every((a) => !a.fast && !a.avg?.fast), JSON.stringify([under.map((a) => a.fast), still.map((a) => a.fast)]));
}
{
  // 呼吸より大きい、ゆっくりした揺れ(0.05 Hz = 3回/分)がある時に、遅い回数に引かれない。15秒の測定で
  const got = [12, 15, 20].map((bpm) => {
    const s = make({ seed: bpm, sec: 15, bpm, shared: null }).map((f) => ({ ...f, y: f.y.map((v) => v + 1.0 * Math.sin(2 * Math.PI * 0.05 * f.t + 1)) }));
    const a = analyze(s, { ...BR, average: true });
    return [bpm, a.rough && +a.rough.toFixed(1), a.avg.rough && +a.avg.rough.toFixed(1)];
  });
  check("B32 大きくゆっくりした揺れがあっても、呼吸の回数(±2)を選ぶ", got.every(([bpm, now, avg]) => Math.abs(now - bpm) <= 2 && Math.abs(avg - bpm) <= 2), JSON.stringify(got));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
