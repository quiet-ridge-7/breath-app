// breath.mjs — 追った点の動きから、呼吸の波と、1分あたりの回数を求める。画面を使わない、純粋な計算。
export const BR = {          // ★ しきい値は、すべて仮の値。実際の結果を見て、調整する
  fs: 10,                    // 1秒に10点に、ならす
  lo: 0.1, hi: 40 / 60,      // 呼吸として扱う速さ(1分に 6〜40 回)
  top: 1.0,                  // これ(1分に60回)まで探し、hi より速い山がいちばん強い時は、回数を出さず「40回以上」にする
  minSec: 12,                // これより短いと、回数を出さない(測定は15秒)
  peakHalf: 0.035,           // 山の幅(±Hz)
  qSel: 0.3,                 // 周期のはっきりした点とみなす、下限
  topMax: 16,                // まとめるのに使う、点の向きの数(多くても)
  minSel: 4,                 // これより少ないと、回数を出さない
  peakMin: 0.45,             // まとめた波の、山のはっきり度の下限
  speedMin: 0.42,            // 「動きの速さ」で見ても、同じ山があること(はっきり度の下限)。ゆっくりした、でたらめな揺れを、除くため
  agreeMin: 0.5,             // 上位の点のうち、同じ回数を示す割合の下限
  movedMax: 0.25,            // 大きく動いた時間の割合の上限
  ampMin: 0.02,              // 動きの大きさの下限(画素。標準偏差)
  okMin: 0.8,                // 追えていたコマの割合が、これより少ない点は、使わない
  allBad: 0.9,               // 除く区間がこれ以上の時は、除かずに計算した「参考」の波だけを作る
  avgPeakMin: 0.3,           // 平均したスペクトルの、山のはっきり度の下限
  avgSpeedMin: 0.3,          // 同じく「動きの速さ」で見た、下限
  sineStep: 0.15,            // 正弦波フィットで調べる回数のきざみ(回/分)
};

export const REASONS = {
  short: "測定が短すぎます",
  moved: "大きく動いた時間が多すぎます",
  none: "呼吸らしい動きが見つかりません",
  weak: "波の周期が、はっきりしません",
  agree: "点ごとの回数が、そろいません",
};

const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) * (v - m)))); };

// ゆっくりした流れ(2次の曲線)を、取り除く
export function detrend(v) {
  const n = v.length;
  if (n < 4) return v.map(() => 0);
  const basis = [];
  for (let d = 0; d < 3; d++) {
    let b = Array.from({ length: n }, (_, i) => Math.pow((2 * i) / (n - 1) - 1, d));
    for (const q of basis) { const c = b.reduce((s, x, i) => s + x * q[i], 0); b = b.map((x, i) => x - c * q[i]); }
    const len = Math.hypot(...b) || 1;
    basis.push(b.map((x) => x / len));
  }
  let out = v.slice();
  for (const q of basis) { const c = out.reduce((s, x, i) => s + x * q[i], 0); out = out.map((x, i) => x - c * q[i]); }
  return out;
}

// 周波数ごとの強さ(Hann 窓)。0.05〜1.0 Hz を、0.0025 Hz きざみで
export function spectrum(v, fs = BR.fs) {
  const n = v.length, f0 = 0.05, df = 0.0025, m = Math.round((1.0 - f0) / df) + 1;
  const wv = v.map((x, i) => x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, n - 1))));
  const freqs = new Array(m), power = new Array(m);
  for (let k = 0; k < m; k++) {
    const f = f0 + k * df, a = (2 * Math.PI * f) / fs, c = Math.cos(a), s = Math.sin(a);
    let re = 0, im = 0, cr = 1, ci = 0;
    for (let i = 0; i < n; i++) { re += wv[i] * cr; im += wv[i] * ci; const t = cr * c - ci * s; ci = cr * s + ci * c; cr = t; }
    freqs[k] = f; power[k] = re * re + im * im;
  }
  return { freqs, power };
}

// 呼吸の速さの範囲の中の、いちばん高い山。範囲の端が高いだけ(山でない)なら、q = 0
export function bandPeak(sp, opt = BR) {
  const { freqs, power } = sp;
  let best = -1, total = 0;
  for (let k = 0; k < freqs.length; k++) {
    if (freqs[k] < opt.lo - 1e-9 || freqs[k] > opt.hi + 1e-9) continue;
    total += power[k];
    if (best < 0 || power[k] > power[best]) best = k;
  }
  if (best < 0 || !(total > 0)) return { f: 0, q: 0 };
  const isPeak = best > 0 && best < power.length - 1 && power[best] >= power[best - 1] && power[best] >= power[best + 1];
  if (!isPeak) return { f: freqs[best], q: 0 };
  let near = 0;
  for (let k = 0; k < freqs.length; k++) if (freqs[k] >= opt.lo - 1e-9 && freqs[k] <= opt.hi + 1e-9 && Math.abs(freqs[k] - freqs[best]) <= opt.peakHalf) near += power[k];
  return { f: freqs[best], q: near / total };
}

// 位置ではなく「動きの速さ」の強さ(速さ = 周波数 × 位置)。でたらめな揺れは、ゆっくりの側に強く出るが、これで、ならされる
export const speedSpectrum = (sp) => ({ freqs: sp.freqs, power: sp.power.map((p, k) => p * sp.freqs[k] * sp.freqs[k]) });

// 呼吸の速さの範囲だけを残す(周波数に分けて、範囲の外を捨てて、戻す)
export function bandpass(v, fs = BR.fs, lo = BR.lo, hi = BR.hi) {
  const n = v.length, out = new Array(n).fill(0);
  const k0 = Math.max(1, Math.floor(((lo - 0.02) * n) / fs)), k1 = Math.min(Math.floor((n - 1) / 2), Math.ceil(((hi + 0.03) * n) / fs));
  for (let k = k0; k <= k1; k++) {
    const a = (2 * Math.PI * k) / n;
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { re += v[i] * Math.cos(a * i); im += v[i] * Math.sin(a * i); }
    for (let i = 0; i < n; i++) out[i] += (2 / n) * (re * Math.cos(a * i) + im * Math.sin(a * i));
  }
  return out;
}

// 大きく動いたコマの、前後1秒に、印を付ける
export function badFrames(samples) {
  const bad = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const gap = i > 0 && samples[i].t - samples[i - 1].t > 1;   // 映像が1秒以上とまった
    if (!samples[i].moved && !gap) continue;
    for (let j = i; j >= 0 && samples[i].t - samples[j].t <= 1; j--) bad[j] = 1;
    for (let j = i; j < samples.length && samples[j].t - samples[i].t <= 1; j++) bad[j] = 1;
  }
  return bad;
}

// 1つの点の、横(x)か縦(y)の動きを、1秒10点にならす。大きく動いた所の「段差」は、つながない(変化 0 とする)
function channel(samples, bad, key, i, bins, fs) {
  const t0 = samples[0].t, sum = new Float64Array(bins), cnt = new Float64Array(bins);
  let level = 0, prev = null;
  for (let k = 0; k < samples.length; k++) {
    const s = samples[k], good = !bad[k] && s.ok[i];
    if (good) { if (prev !== null) level += s[key][i] - prev; prev = s[key][i]; } else prev = null;
    const b = Math.min(bins - 1, Math.floor((s.t - t0) * fs));
    sum[b] += level; cnt[b] += 1;
  }
  const v = new Array(bins);
  let last = -1;
  for (let b = 0; b < bins; b++) {
    if (!cnt[b]) continue;
    v[b] = sum[b] / cnt[b];
    for (let j = last + 1; j < b; j++) v[j] = last < 0 ? v[b] : v[last] + ((v[b] - v[last]) * (j - last)) / (b - last);
    last = b;
  }
  for (let j = last + 1; j < bins; j++) v[j] = last < 0 ? 0 : v[last];
  return v;
}

// 選んだ動き(横か縦)を、向きと大きさをそろえて、1つの波にまとめる。先頭(いちばん周期のはっきりしたもの)が手本
function combine(list, bins, opt) {
  const filtered = list.map((c) => { const b = bandpass(c.d, opt.fs, opt.lo, opt.hi); return { ...c, b, sd: std(b) || 1 }; });
  const ref = filtered[0], wave = new Array(bins).fill(0);
  let wsum = 0, amp = 0;
  for (const c of filtered) {
    const sign = c.b.reduce((s, v, k) => s + v * ref.b[k], 0) >= 0 ? 1 : -1, w = Math.max(c.q, 0.05) ** 2;
    for (let k = 0; k < bins; k++) wave[k] += (sign * w * c.b[k]) / c.sd;
    wsum += w; amp += c.sd;
  }
  for (let k = 0; k < bins; k++) wave[k] /= wsum || 1;
  // まとめた波は「上向き = 画面の上」にそろえる(手本が縦の動きなら、符号を反対にする。画像の y は下向き)
  if (ref.key === "y") for (let k = 0; k < bins; k++) wave[k] = -wave[k];
  return { wave, amp: amp / filtered.length };
}

// 点ごとの横と縦の動き(opt.keys を指定した時は、その値)を「候補」にして、周期のはっきりした順に並べる
function candidates(samples, bad, bins, opt) {
  const keys = opt.keys || ["x", "y"], N = samples[0][keys[0]].length, chans = [];
  let tracked = 0;
  for (let i = 0; i < N; i++) {
    if (samples.reduce((s, f) => s + f.ok[i], 0) / samples.length < opt.okMin) continue;
    tracked++;
    for (const key of keys) {
      const d = detrend(channel(samples, bad, key, i, bins, opt.fs));
      if (std(d) < 1e-4) continue;   // まったく動かない
      const sp = spectrum(d, opt.fs), pk = bandPeak(sp, opt), sv = bandPeak(speedSpectrum(sp), opt);
      chans.push({ d, sp, f: pk.f, q: pk.q, sf: sv.f, sq: sv.q, key, i });
    }
  }
  chans.sort((a, b) => b.q - a.q);
  return { chans, tracked };
}

// 候補ごとの周期の強さ(スペクトル)を、大きさをそろえて平均する。周期のはっきりした候補ほど、重くする。
// 波を足さないので、上下が逆の動きや、時間のずれた動きも、打ち消し合わない
export function averageSpectrum(list, opt = BR) {
  let freqs = [], power = null, wsum = 0;
  for (const c of list) {
    const sp = c.sp;
    let total = 0;
    for (let k = 0; k < sp.freqs.length; k++) if (sp.freqs[k] >= opt.lo - 1e-9 && sp.freqs[k] <= opt.hi + 1e-9) total += sp.power[k];
    if (!(total > 0)) continue;
    const w = Math.max(c.q, 0.05) ** 2;
    if (!power) { freqs = sp.freqs; power = new Array(freqs.length).fill(0); }
    for (let k = 0; k < freqs.length; k++) power[k] += (w * sp.power[k]) / total;
    wsum += w;
  }
  if (power) for (let k = 0; k < power.length; k++) power[k] /= wsum;
  return { freqs, power: power || [] };
}

// 参考の回数(回/分): 呼吸の速さの範囲の中の、いちばん高い山。範囲の端が高いだけの所は、山とみなさない。山がなければ null
export function roughPeak(sp, opt = BR) {
  const { freqs, power } = sp;
  let best = -1;
  for (let k = 1; k < freqs.length - 1; k++) {
    if (freqs[k] < opt.lo - 1e-9 || freqs[k] > opt.hi + 1e-9) continue;
    if (!(power[k] > 0) || power[k] < power[k - 1] || power[k] < power[k + 1]) continue;
    if (best < 0 || power[k] > power[best]) best = k;
  }
  return best < 0 ? null : freqs[best] * 60;
}

// 回数を出す範囲(hi = 40回/分)より速い山が、いちばん強いかを調べる(範囲の中だけを探すと、ゆっくりした揺れを 6回などと出すため)。
// list: [{ sp, k(重みの係数。なければ 1) }]。速い山がいちばん高く、はっきりしていれば { bpm, spectrum }、そうでなければ null
export function fastPeak(list, opt = BR) {
  const wide = { ...opt, hi: opt.top };
  const sp = averageSpectrum(list.map((c) => ({ sp: c.sp, q: Math.max(bandPeak(c.sp, wide).q, 0.05) * (c.k ?? 1) })), wide);
  const bpm = roughPeak(sp, wide);
  if (bpm === null || bpm <= opt.hi * 60 + 1e-9) return null;
  let total = 0, near = 0;
  for (let k = 0; k < sp.freqs.length; k++) {
    const f = sp.freqs[k];
    if (f < wide.lo - 1e-9 || f > wide.hi + 1e-9) continue;
    total += sp.power[k];
    if (Math.abs(f - bpm / 60) <= opt.peakHalf) near += sp.power[k];
  }
  return near / total >= opt.avgPeakMin ? { bpm, spectrum: sp } : null;
}

// 回数を選ぶ時は「強さ × 周波数」の山を使う。頭や体のゆっくりした揺れや姿勢のずれは大きいので、
// 強さだけで選ぶと、6回/分などの遅い回数に引かれる
export const tilt = (sp) => ({ freqs: sp.freqs, power: sp.power.map((p, k) => p * sp.freqs[k]) });

// 回数にする山。f は tilt の後で、いちばん高い山。q は、はっきり度(もとの強さのうち、山の近くに集まる割合)
export function pickPeak(sp, opt = BR) {
  const bpm = roughPeak(tilt(sp), opt);
  if (bpm === null) return { f: 0, q: 0 };
  const f = bpm / 60;
  let total = 0, near = 0;
  for (let k = 0; k < sp.freqs.length; k++) {
    if (sp.freqs[k] < opt.lo - 1e-9 || sp.freqs[k] > opt.hi + 1e-9) continue;
    total += sp.power[k];
    if (Math.abs(sp.freqs[k] - f) <= opt.peakHalf) near += sp.power[k];
  }
  return { f, q: total > 0 ? near / total : 0 };
}

// 平均したスペクトルで、回数を判定する。reference: 除かずに計算した時など、合格にしない
function judgeAverage(chans, bins, duration, moved, reference, opt) {
  const sp = averageSpectrum(chans, opt), pk = pickPeak(sp, opt), sv = bandPeak(speedSpectrum(sp), opt);
  const part = (from, to) => {
    const list = chans.map((c) => { const half = spectrum(detrend(c.d.slice(from, to)), opt.fs); return { sp: half, q: c.q }; });
    const p = pickPeak(averageSpectrum(list, opt), opt);
    return p.q > 0 ? p.f * 60 : null;
  };
  const half = Math.floor(bins / 2), halfA = chans.length ? part(0, half) : null, halfB = chans.length ? part(bins - half, bins) : null;
  const top = chans.slice(0, opt.topMax), amp = mean(top.map((c) => std(bandpass(c.d, opt.fs, opt.lo, opt.hi))));
  const speed = Math.abs(sv.f - pk.f) <= opt.peakHalf ? sv.q : 0;
  const reason = reference ? "moved" : !chans.length ? "none" : duration < opt.minSec ? "short" : moved > opt.movedMax ? "moved"
    : amp < opt.ampMin ? "none" : pk.q < opt.avgPeakMin || speed < opt.avgSpeedMin ? "weak"
      : null;
  // 前半と後半の回数(halfA, halfB)は、判定には使わず、参考として表示する
  return { ok: !reason, bpm: reason ? null : pk.f * 60, rough: pk.f > 0 ? pk.f * 60 : null, reason, message: reason ? REASONS[reason] : "", peak: pk.q, speed, halfA, halfB, reference, spectrum: sp };
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// 長さ 1 で、たがいに直角な組にする。先に basis の成分を取り除く
function ortho(vectors, basis) {
  const out = [];
  for (let v of vectors) {
    v = v.slice();
    for (const q of [...basis, ...out]) { const c = dot(v, q); for (let i = 0; i < v.length; i++) v[i] -= c * q[i]; }
    const len = Math.sqrt(dot(v, v));
    if (len > 1e-9) out.push(v.map((x) => x / len));
  }
  return out;
}

const designs = new Map();   // 長さごとの、当てはめる形(作り直さないように、覚えておく)
function sineDesign(n, opt) {
  const key = [n, opt.fs, opt.lo, opt.hi, opt.sineStep].join();
  if (!designs.has(key)) {
    const t = Array.from({ length: n }, (_, i) => i / opt.fs), u = t.map((_, i) => (2 * i) / Math.max(1, n - 1) - 1);
    const trend = ortho([u.map(() => 1), u, u.map((x) => x * x)], []), freqs = [];
    for (let bpm = opt.lo * 60; bpm <= opt.hi * 60 + 1e-9; bpm += opt.sineStep) {
      const w = (2 * Math.PI * bpm) / 60;
      freqs.push({ bpm, q: ortho([t.map((x) => Math.cos(w * x)), t.map((x) => Math.sin(w * x))], trend) });
    }
    if (designs.size > 8) designs.clear();
    designs.set(key, freqs);
  }
  return designs.get(key);
}

// 正弦波フィット: すべての候補に、共通の周波数の正弦波(大きさと時間のずれは、候補ごと)を当てはめる。
// 候補の d は、ゆっくりした流れ(2次の曲線)を取り除いた後の値。説明できた割合(R²)を、当てはまりのよい候補ほど重くして足し、
// いちばん高い山の周波数を回数にする(範囲の端は選ばない)。合格の基準は作っていないので、いつも参考(ok = false)
export function sineFit(list, opt = BR) {
  const none = { ok: false, rough: null, r2: 0, message: "" };
  if (!list.length || list[0].d.length < 20) return none;
  const freqs = sineDesign(list[0].d.length, opt), sum = new Array(freqs.length).fill(0);
  let wsum = 0;
  for (const c of list) {
    const total = dot(c.d, c.d);
    if (!(total > 1e-12)) continue;
    const r2 = freqs.map((f) => f.q.reduce((s, q) => s + dot(c.d, q) ** 2, 0) / total), w = Math.max(...r2) ** 2;
    for (let k = 0; k < sum.length; k++) sum[k] += w * r2[k];
    wsum += w;
  }
  let best = -1;
  for (let k = 1; k < sum.length - 1; k++) if (sum[k] > 0 && sum[k] >= sum[k - 1] && sum[k] >= sum[k + 1] && (best < 0 || sum[k] > sum[best])) best = k;
  return best < 0 ? none : { ok: false, rough: freqs[best].bpm, r2: sum[best] / wsum, message: "" };
}

// samples: [{ t(秒), x: [点ごとの横のずれ], y: [縦のずれ], ok: [追えたか], moved, (away, jumped, mostlyLost) }]
// opt.average を指定すると、返り値の avg に、スペクトルを平均した判定、sine に正弦波フィットを付ける
export function analyze(samples, opt = BR) {
  const duration = samples.length > 1 ? samples[samples.length - 1].t - samples[0].t : 0;
  const q = { peak: 0, speed: 0, agree: 0, halfA: null, halfB: null, moved: 0, amp: 0, used: 0, tracked: 0, causes: null, unfiltered: false };
  let avg = null, sine = null, fast = false;
  const mark = () => { if (avg) avg.fast = fast; if (sine) sine.fast = fast; };   // 速すぎる印は、3つの判定に同じく付ける
  // 前半と後半の回数。判定には使わず、参考として表示する
  const halves = (wave) => {
    const half = Math.floor(wave.length / 2);
    const [a, b] = [wave.slice(0, half), wave.slice(wave.length - half)].map((part) => pickPeak(spectrum(detrend(part), opt.fs), opt));
    q.halfA = a.q > 0 ? a.f * 60 : null; q.halfB = b.q > 0 ? b.f * 60 : null;
  };
  // 合格でない時も、波があれば、参考の回数(rough)を付ける
  const fail = (reason, wave = [], reference = false) => {
    if (wave.length) halves(wave);
    return { ok: false, bpm: null, rough: wave.length ? roughPeak(tilt(spectrum(detrend(wave), opt.fs)), opt) : null, reason, message: REASONS[reason], quality: q, wave, reference, avg, sine, fast, fs: opt.fs, duration };
  };
  if (duration < 5) return fail("short");
  const bad = badFrames(samples);
  q.moved = bad.reduce((s, v) => s + v, 0) / samples.length;
  const share = (key) => samples.reduce((s, f) => s + (f[key] ? 1 : 0), 0) / samples.length;
  q.causes = { away: share("away"), jumped: share("jumped"), lost: share("mostlyLost") };   // 前後1秒を広げる前の、コマの割合
  const bins = Math.floor(duration * opt.fs) + 1;
  const { chans, tracked } = candidates(samples, bad, bins, opt);
  q.tracked = tracked;
  fast = !!fastPeak(chans, opt);
  const sel = chans.filter((c) => c.q >= opt.qSel).slice(0, opt.topMax);
  q.used = sel.length;
  if (q.moved >= opt.allBad) {
    // ほとんどの区間が除かれる時は、除かずに計算した「参考」の波を作る(回数は出さない)
    const raw = candidates(samples, new Uint8Array(samples.length), bins, opt).chans;
    const good = raw.filter((c) => c.q >= opt.qSel).slice(0, opt.topMax), pool = good.length >= opt.minSel ? good : raw.slice(0, opt.minSel);
    q.unfiltered = pool.length > 0;
    fast = !!fastPeak(raw, opt);
    if (opt.average) { avg = judgeAverage(raw, bins, duration, q.moved, true, opt); sine = sineFit(raw, opt); mark(); }
    return fail(duration < opt.minSec ? "short" : "moved", pool.length ? combine(pool, bins, opt).wave : [], pool.length > 0);
  }
  if (opt.average) { avg = judgeAverage(chans, bins, duration, q.moved, false, opt); sine = sineFit(chans, opt); mark(); }
  if (sel.length < opt.minSel) {
    // 足りない時も、良い順に使って「参考」の波を作る(回数は出さない)
    const pool = chans.slice(0, opt.minSel);
    return fail(duration < opt.minSec ? "short" : q.moved > opt.movedMax ? "moved" : "none", pool.length ? combine(pool, bins, opt).wave : [], pool.length > 0);
  }
  const { wave, amp } = combine(sel, bins, opt);
  q.amp = amp;
  const sp = spectrum(detrend(wave), opt.fs), pk = pickPeak(sp, opt), sv = bandPeak(speedSpectrum(sp), opt);
  q.peak = pk.q;
  q.speed = Math.abs(sv.f - pk.f) <= opt.peakHalf ? sv.q : 0;
  const bpm = pk.f * 60;
  const top = chans.slice(0, Math.max(opt.minSel, Math.ceil(chans.length / 4)));
  q.agree = top.filter((c) => c.sq > 0 && Math.abs(c.sf - pk.f) <= 0.04).length / top.length;
  if (duration < opt.minSec) return fail("short", wave);
  if (q.moved > opt.movedMax) return fail("moved", wave);
  if (q.amp < opt.ampMin) return fail("none", wave);
  if (q.peak < opt.peakMin || q.speed < opt.speedMin) return fail("weak", wave);
  if (q.agree < opt.agreeMin) return fail("agree", wave);
  halves(wave);
  return { ok: true, bpm, rough: bpm, reason: null, message: "", quality: q, wave, reference: false, avg, sine, fast, fs: opt.fs, duration };
}

// ---- 波形の出来の点数(100点満点) ----
// ★ 重みと基準は、すべて仮。波のきれいさの点数で、本当の呼吸と合っているかは、分からない
export const SCORE = {
  weights: { peak: 40, agree: 30, halves: 20, still: 10 },
  peakFull: 0.9,             // 山のはっきり度が、これ以上なら満点
  halfNear: 1, halfFar: 5,   // 前半と後半の回数の差(回/分)。near 以下は満点、far 以上は 0点
};

// result: analyze の結果。 戻り値: { total, points, why }。点数を出さない時は total = null で、why に理由
export function waveScore(result, opt = BR, sc = SCORE) {
  const why = !result?.wave?.length ? "none" : result.reference ? "reference" : result.duration < opt.minSec ? "short" : null;
  if (why) return { total: null, points: null, why };
  const { peak, agree, halfA, halfB, moved } = result.quality, part = (v) => Math.max(0, Math.min(1, v));
  const rate = {
    peak: part(peak / sc.peakFull),                       // 周期のはっきりさ
    agree: part(agree),                                   // 点ごとの回数のそろい
    halves: halfA === null || halfB === null ? 0 : part((sc.halfFar - Math.abs(halfA - halfB)) / (sc.halfFar - sc.halfNear)),   // 前半と後半の一致
    still: part(1 - moved / opt.movedMax),                // 大きく動いた時間の少なさ
  };
  const points = Object.fromEntries(Object.entries(sc.weights).map(([k, w]) => [k, Math.round(w * rate[k])]));
  return { total: Object.values(points).reduce((a, v) => a + v, 0), points, why: null };
}

export function scoreText(result) {
  const s = waveScore(result), w = SCORE.weights;
  if (s.total !== null) return "点数 " + s.total + " / 100(周期 " + s.points.peak + "/" + w.peak + "、そろい " + s.points.agree + "/" + w.agree + "、前後半 " + s.points.halves + "/" + w.halves + "、静止 " + s.points.still + "/" + w.still + ")";
  return "点数 —" + { none: "", reference: "(参考の波には、点数を付けません)", short: "(測定が短いので、付けません)" }[s.why];
}

// タップ(吸うたび)の時刻(秒)から、1分あたりの回数。3回未満、または10秒未満は、出さない
export function tapRate(taps) {
  if (taps.length < 3) return null;
  const span = taps[taps.length - 1] - taps[0];
  return span >= 10 ? ((taps.length - 1) / span) * 60 : null;
}

// 数値だけの CSV(映像は入らない)。tap の列は、タップの直後のコマに 1
export function toCsv(samples, taps) {
  if (!samples.length) return "";
  const n = samples[0].x.length, head = ["time_s", "moved", "tap"];
  for (let i = 0; i < n; i++) head.push("x" + i, "y" + i, "ok" + i);
  const rows = [head.join(",")];
  let k = 0;
  for (const s of samples) {
    let tap = 0;
    while (k < taps.length && taps[k] <= s.t) { tap++; k++; }
    const row = [s.t.toFixed(3), s.moved ? 1 : 0, tap];
    for (let i = 0; i < n; i++) row.push(s.x[i].toFixed(4), s.y[i].toFixed(4), s.ok[i]);
    rows.push(row.join(","));
  }
  return rows.join("\n") + "\n";
}
