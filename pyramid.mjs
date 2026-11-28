// pyramid.mjs — ラプラシアンピラミッドで、画素の明るさの時間変化から呼吸の波を作る。画面を使わない、純粋な計算。
//   画像を「細かい模様」から「粗い模様」の段に分け、画素ごとの明るさの変化を「候補」にする。
//   候補の選び方、まとめ方、回数の判定は、点の動きと同じ breath.mjs を使う。拡大した映像は作らない。
import { BR, analyze } from "./breath.mjs";

export const PYR = {          // ★ すべて仮の値
  levels: 3,                  // 使う段の数(いちばん粗い残り=全体の明るさは、使わない)
  top: 50,                    // 段ごとに、変化の大きい画素を、この数まで使う
  lagSec: 1,                  // 変化の大きさは、この秒数だけ離れた値の差で調べる
  minPixels: 20,              // 対象の画素がこれより少ないと、測らない
};

const clamp = (i, n) => (i < 0 ? 0 : i >= n ? n - 1 : i);

// ぼかして、縦横を半分にする(重み 1-4-6-4-1)
export function reduce(src, w, h) {
  const nw = (w + 1) >> 1, nh = (h + 1) >> 1, tmp = new Float32Array(nw * h), out = new Float32Array(nw * nh);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < nw; x++) {
      const c = 2 * x;
      tmp[y * nw + x] = (src[r + clamp(c - 2, w)] + 4 * src[r + clamp(c - 1, w)] + 6 * src[r + c] + 4 * src[r + clamp(c + 1, w)] + src[r + clamp(c + 2, w)]) / 16;
    }
  }
  for (let y = 0; y < nh; y++) {
    const c = 2 * y;
    for (let x = 0; x < nw; x++) out[y * nw + x] = (tmp[clamp(c - 2, h) * nw + x] + 4 * tmp[clamp(c - 1, h) * nw + x] + 6 * tmp[c * nw + x] + 4 * tmp[clamp(c + 1, h) * nw + x] + tmp[clamp(c + 2, h) * nw + x]) / 16;
  }
  return { data: out, w: nw, h: nh };
}

// 半分の画像を、w × h に広げる
export function expand(src, sw, sh, w, h) {
  const tmp = new Float32Array(w * sh), out = new Float32Array(w * h);
  for (let y = 0; y < sh; y++) {
    const r = y * sw;
    for (let x = 0; x < w; x++) {
      const i = x >> 1;
      tmp[y * w + x] = x & 1 ? (src[r + i] + src[r + clamp(i + 1, sw)]) / 2 : (src[r + clamp(i - 1, sw)] + 6 * src[r + i] + src[r + clamp(i + 1, sw)]) / 8;
    }
  }
  for (let y = 0; y < h; y++) {
    const i = y >> 1, a = clamp(i - 1, sh) * w, b = i * w, c = clamp(i + 1, sh) * w;
    for (let x = 0; x < w; x++) out[y * w + x] = y & 1 ? (tmp[b + x] + tmp[c + x]) / 2 : (tmp[a + x] + 6 * tmp[b + x] + tmp[c + x]) / 8;
  }
  return out;
}

// 段ごとの「細かさの成分」(その段の画像 − 1つ粗い段を広げた画像)と、いちばん粗い残り
export function laplacian(gray, w, h, levels = PYR.levels) {
  const bands = [];
  let g = { data: gray, w, h };
  for (let l = 0; l < levels; l++) {
    const next = reduce(g.data, g.w, g.h), up = expand(next.data, next.w, next.h, g.w, g.h);
    bands.push({ data: Float32Array.from(g.data, (v, i) => v - up[i]), w: g.w, h: g.h });
    g = next;
  }
  return { bands, rest: g };
}

// 1つの枠の、1回の測定。w, h: 切り出した画像の大きさ。accept(x, y): 使ってよい場所(切り出しの中の位置)
export function createPyramid(w, h, accept, opt = PYR) {
  const index = [];           // 段ごとの、使う画素の番号
  for (let l = 0, lw = w, lh = h; l < opt.levels; l++, lw = (lw + 1) >> 1, lh = (lh + 1) >> 1) {
    const list = [];
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) if (accept(x * 2 ** l, y * 2 ** l)) list.push(y * lw + x);
    index.push(list);
  }
  const total = index.reduce((s, list) => s + list.length, 0), usable = total >= opt.minPixels;
  const done = [];            // 1秒10点にならした値
  let bin = null;
  const close = (b) => ({ t: b.k / BR.fs + b.k * 1e-9, v: Float32Array.from(b.sum, (s) => s / b.n), away: b.away });

  // gray: 切り出した画像の明るさ。t: 秒。away: 顔がずれた、または見えないコマ
  function add(t, gray, away = false) {
    const k = Math.floor(t * BR.fs);
    if (bin && bin.k !== k) { done.push(close(bin)); bin = null; }
    if (!bin) bin = { k, n: 0, away: false, sum: new Float64Array(total) };
    const { bands } = laplacian(gray, w, h, opt.levels);
    let j = 0;
    for (let l = 0; l < opt.levels; l++) for (const i of index[l]) bin.sum[j++] += bands[l].data[i];
    bin.n++; bin.away = bin.away || away;
  }

  // 段ごとに、変化の大きい画素を選ぶ。離れた2つの時刻の差で調べる(姿勢のずれの段差を、拾いにくい)
  function pick(frames) {
    const lag = Math.max(1, Math.round(opt.lagSec * BR.fs)), chosen = [], counts = [];
    const anyGood = frames.some((f, k) => k >= lag && !f.away && !frames[k - lag].away);
    let start = 0;
    for (const list of index) {
      const scores = list.map((_, n) => {
        const j = start + n;
        let sum = 0, sq = 0, c = 0;
        for (let k = lag; k < frames.length; k++) {
          if (anyGood && (frames[k].away || frames[k - lag].away)) continue;
          const d = frames[k].v[j] - frames[k - lag].v[j]; sum += d; sq += d * d; c++;
        }
        return { j, s: c ? sq / c - (sum / c) ** 2 : 0 };
      });
      const best = scores.sort((a, b) => b.s - a.s).slice(0, opt.top);
      counts.push(best.length); for (const b of best) chosen.push(b.j);
      start += list.length;
    }
    return { chosen, counts };
  }

  // いままでの分で、波と回数を計算する。返り値: breath.mjs の analyze の結果 + pixels(対象と、使った数)
  function result() {
    const frames = bin ? [...done, close(bin)] : done;
    const { chosen, counts } = pick(frames);
    const ok = new Uint8Array(chosen.length).fill(1);
    const samples = frames.map((f) => ({ t: f.t, v: chosen.map((j) => f.v[j]), ok, moved: f.away, away: f.away }));
    return { ...analyze(samples, { ...BR, keys: ["v"], average: true }), pixels: { total, used: chosen.length, levels: counts } };
  }

  return { total, usable, add, result, get frames() { return done.length + (bin ? 1 : 0); } };
}
