import { BR, spectrum, detrend, averageSpectrum, roughPeak } from "./breath.mjs";
import { mergeRates, mergeText, collectItems } from "./merge.mjs";

let bad = 0;
const check = (name, ok, info = "") => { console.log((ok ? "OK " : "NG ") + name + (ok ? "" : "  <- " + info)); if (!ok) bad++; };

// 指定した回数/分の正弦波(15秒、10コマ/秒)から、平均の判定に似た結果を作る
function fake(bpm, { peak = 0.8, ok = true, reference = false, noise = 0.1, seed = 1 } = {}) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  const n = Math.round(BR.fs * 15), v = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * bpm / 60) * (i / BR.fs)) + noise * rnd());
  return { ok, peak, reference, rough: bpm, spectrum: spectrum(detrend(v), BR.fs) };
}
const item = (name, bpm, opt) => ({ name, avg: fake(bpm, opt) });

{
  const m = mergeRates([item("a", 15, { seed: 1 }), item("b", 15, { seed: 2 }), item("c", 15, { seed: 3 }), item("d", 15, { seed: 4 })]);
  check("G1 4か所とも 15 回/分なら、15 ± 1 で、はっきりした数(ok)", Math.abs(m.rate - 15) <= 1 && m.level === "ok" && m.agree === 4 && m.used === 4, JSON.stringify([m.rate, m.level, m.agree]));
  const t = mergeText(m);
  check("G2 文: 回数だけで、(参考)も説明の文もない", /^1[45]\.\d$/.test(t.main) && t.note === "", JSON.stringify(t));
}
{
  const m = mergeRates([item("a", 15, { seed: 1 }), item("b", 15, { seed: 2 }), item("c", 15, { seed: 3 }), item("x", 27, { seed: 4, peak: 0.5, ok: false })]);
  check("G3 1か所だけ違っても(27 回/分、弱い)、15 ± 1 のまま。違う所の名前が出る", Math.abs(m.rate - 15) <= 1 && m.agree === 3 && m.others.join() === "x", JSON.stringify([m.rate, m.agree, m.others]));
}
{
  const m = mergeRates([item("a", 12, { seed: 1 }), item("b", 18, { seed: 2 }), item("c", 24, { seed: 3 }), item("d", 30, { seed: 4 })]);
  const t = mergeText(m);
  check("G4 みんな違う回数なら「参考」", m.level === "ref" && /\(参考\)$/.test(t.main) && t.note === "", JSON.stringify([m.level, t]));
}
{
  const m = mergeRates([item("a", 15, { reference: true, ok: false }), item("b", 15, { reference: true, ok: false, seed: 2 }), item("c", 15, { reference: true, ok: false, seed: 3 })]);
  check("G5 すべて「参考」(動きが多い)なら、回数は出ても「参考」止まり", m.level === "ref" && Math.abs(m.rate - 15) <= 1, JSON.stringify([m.rate, m.level]));
}
{
  const one = mergeRates([item("a", 15)]), text = mergeText(one);
  check("G6 1か所だけなら、「参考」で出す", one.level === "ref" && Math.abs(one.rate - 15) <= 1 && /\(参考\)$/.test(text.main) && text.note === "", JSON.stringify([one.rate, one.level, text]));
  const quick = mergeRates([item("a", 50, { seed: 1 }), item("b", 50, { seed: 2, ok: false })].map((it) => ({ ...it, avg: { ...it.avg, fast: true } })));
  const t50 = mergeText(quick);
  check("G12 全部が 50 回/分なら、「40回以上」。緩い数は出さない", quick.fast && quick.rate === 40 && quick.agree === 2 && t50.main === "40回以上" && t50.note === "" && !mergeRates([item("a", 15, { seed: 1 }), item("b", 38, { seed: 2 })]).fast, JSON.stringify([quick.fast, quick.rate, t50]));
  const few = mergeRates([item("a", 15, { seed: 1 }), item("b", 15, { seed: 2 }), item("c", 24, { seed: 3, peak: 0.4 }), item("d", 29, { seed: 4, peak: 0.4 }), item("e", 33, { seed: 5, peak: 0.4 })]);
  check("G13 合格があって「同じ」が2個なら、全体の6割に届かなくても ok", Math.abs(few.rate - 15) <= 1 && few.agree === 2 && few.used === 5 && few.level === "ok", JSON.stringify([few.rate, few.agree, few.level]));
  check("G7 何もなければ、測れません", mergeRates([]).rate === null && mergeText(null).main === "測れません", "");
}
{
  // 強い2か所(12回/分、peak 0.9)と、弱い2か所(20回/分、peak 0.2): 強い方に寄る
  const m = mergeRates([item("s1", 12, { peak: 0.9, seed: 1 }), item("s2", 12, { peak: 0.9, seed: 2 }), item("w1", 20, { peak: 0.2, ok: false, seed: 3 }), item("w2", 20, { peak: 0.2, ok: false, seed: 4 })]);
  check("G8 山のはっきりした結果ほど重く、12 回/分に寄る", Math.abs(m.rate - 12) <= 1, JSON.stringify([m.rate, m.level]));
}
{
  const r = (avg) => ({ ok: true, avg });
  const a = fake(15), b = fake(15, { seed: 2 }), c = fake(15, { seed: 3 }), d = fake(23, { seed: 4 });
  const last = {
    keys: ["neck", "notch"],
    neck: { result: r(a), proj: r(b) }, notch: { result: r(c) }, sideProj: { right: null, left: r(a) }, bridgeProj: r(c),
    shoulders: { right: r(a), left: null }, steady: { right: r(d), left: null },
    extras: { bridge: { result: r(b) } }, fix: null,
  };
  const names = collectItems(last).map((it) => it.name);
  check("G9 集める: 首2・胸骨上窩1・右肩(補正ありだけ)・左肩の射影・鼻すじ2 の 7 つ。同じ位置を二重に数えない", names.join() === "首(点の動き),首(縦の射影),胸骨上窩(点の動き),右肩,左肩(縦の射影),鼻すじ,鼻すじ(縦の射影)" && collectItems(last).find((it) => it.name === "右肩").avg === d, names.join());
  check("G10 結果がなければ、空", collectItems(null).length === 0 && collectItems({ keys: ["neck"], neck: null }).length === 0, "");
}

console.log(bad ? bad + " 件 NG" : "すべて OK");
process.exit(bad ? 1 : 0);
