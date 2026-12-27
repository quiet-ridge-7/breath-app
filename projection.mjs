// projection.mjs — 「縦の射影と相関」で、呼吸の波を作る。画面を使わない、純粋な計算。
//   枠を縦長の帯に分け、帯ごとに、横に並ぶ画素を平均して、縦1列の明るさ(射影)にする。
//   最初のコマの射影と、いまの射影が、上下に何画素ずれているかを、相関がいちばん高い位置から求める。
//   帯ごとのずれを「候補」にして、選び方、まとめ方、回数の判定は、点の動きと同じ breath.mjs を使う。
import { BR, analyze } from "./breath.mjs";

export const PROJ = {       // ★ すべて仮の値
  strips: 10,               // 帯の数(多くても)。使える場所が狭い時は、少なくする
  minInRow: 3,              // 帯の1行に、使える画素がこれより少ない行は、使わない
  maxLag: 4,                // 探す上下のずれ(画素。多くても)。半分を超えたら、基準を取り直す。行が少ない帯は、小さくする
  minRows: 12,              // 帯の行がこれより少ないと、その帯は使わない
  minCorr: 0.5,             // 相関がこれより低いコマは、追えていないとする
};

// a(いま)が、b(基準)から下へ何画素ずれたか。平均と大きさをそろえた相関(明るさの足し算・掛け算の変化に強い)を、
// 整数のずれごとに調べ、いちばん高い所のまわりを放物線で当てはめる。返り値: { d, corr, edge(探す範囲の端) }
export function profileShift(a, b, maxLag = PROJ.maxLag) {
  const n = a.length, from = maxLag, to = n - maxLag, m = to - from, score = [];
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = from; y < to; y++) { const p = a[y], q = b[y - lag]; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q; }
    const va = saa - (sa * sa) / m, vb = sbb - (sb * sb) / m;
    score.push(va > 1e-9 && vb > 1e-9 ? (sab - (sa * sb) / m) / Math.sqrt(va * vb) : 0);
  }
  let best = 0;
  for (let i = 1; i < score.length; i++) if (score[i] > score[best]) best = i;
  const edge = best === 0 || best === score.length - 1;
  let d = best - maxLag;
  if (!edge) {
    const l = score[best - 1], c = score[best], r = score[best + 1], den = l - 2 * c + r;
    if (den < -1e-12) d += Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / den));
  }
  return { d, corr: score[best], edge };
}

// 上下に 1-2-1 でならす(ざらつきを減らす)
const smooth = (v) => Float64Array.from(v, (x, i) => (v[Math.max(0, i - 1)] + 2 * x + v[Math.min(v.length - 1, i + 1)]) / 4);

// 1つの枠の、1回の測定。w, h: 切り出した画像の大きさ。accept(x, y): 使ってよい場所。使い方は createPyramid と同じ
export function createProjection(w, h, accept, opt = PROJ) {
  // 帯は、使える場所の左右の幅だけを、分ける(狭い枠や、襟の線で欠けた枠でも、帯の数がへらないように)
  let left = w, right = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (accept(x, y)) { left = Math.min(left, x); right = Math.max(right, x); }
  const span = right - left + 1, count = span > 0 ? Math.min(opt.strips, Math.floor(span / opt.minInRow)) : 0;
  const strips = [], lags = [];      // 帯ごとの、行(行の中の画素の番号)の並びと、探すずれの大きさ
  for (let s = 0; s < count; s++) {
    const x0 = left + Math.floor((s * span) / count), x1 = left + Math.floor(((s + 1) * span) / count);
    let run = [], longest = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = x0; x < x1; x++) if (accept(x, y)) row.push(y * w + x);
      if (row.length >= opt.minInRow) run.push(row); else run = [];
      if (run.length > longest.length) longest = run.slice();
    }
    if (longest.length >= opt.minRows) { strips.push(longest); lags.push(Math.min(opt.maxLag, Math.floor((longest.length - 8) / 2))); }
  }
  const total = strips.length, usable = total >= BR.minSel;   // total: 使える帯の数
  const refs = strips.map(() => null), offset = new Float64Array(strips.length), last = new Float64Array(strips.length);
  const done = [];          // 1秒10点にならした値
  let bin = null;
  const close = (b) => ({ t: b.k / BR.fs + b.k * 1e-9, v: Float32Array.from(b.sum, (x, i) => (b.n[i] ? x / b.n[i] : 0)), ok: Uint8Array.from(b.n, (n) => (n ? 1 : 0)), away: b.away });

  function add(t, gray, away = false) {
    const k = Math.floor(t * BR.fs);
    if (bin && bin.k !== k) { done.push(close(bin)); bin = null; }
    if (!bin) bin = { k, away: false, sum: new Float64Array(strips.length), n: new Uint16Array(strips.length) };
    bin.away = bin.away || away;
    strips.forEach((rows, s) => {
      const profile = smooth(Float64Array.from(rows, (row) => { let sum = 0; for (const i of row) sum += gray[i]; return sum / row.length; }));
      if (!refs[s]) refs[s] = profile;
      const r = profileShift(profile, refs[s], lags[s]), good = !r.edge && r.corr >= opt.minCorr;
      if (good) { last[s] = offset[s] + r.d; bin.sum[s] += last[s]; bin.n[s]++; }
      // ずれが大きい、または似ていない時は、基準を取り直す(それまでのずれは、引き継ぐ)
      if (!good || Math.abs(r.d) > lags[s] / 2) { refs[s] = profile; offset[s] = last[s]; }
    });
  }

  // いままでの分で、波と回数を計算する。返り値: breath.mjs の analyze の結果。average = false は、途中の波形用(軽い)
  function result(average = true) {
    const frames = bin ? [...done, close(bin)] : done;
    const samples = frames.map((f) => ({ t: f.t, v: f.v, ok: f.ok, moved: f.away, away: f.away }));
    return analyze(samples, { ...BR, keys: ["v"], average });
  }

  return { total, usable, add, result, get frames() { return done.length + (bin ? 1 : 0); } };
}
