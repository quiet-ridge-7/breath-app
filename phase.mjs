// phase.mjs — 局所位相(Riesz ピラミッド)で、模様の位置のずれから呼吸の波を作る。画面を使わない、純粋な計算。
//   ラプラシアンピラミッドの各段に Riesz 変換(横と縦の、近似の微分)をかけ、前のコマからの位相の変化を、
//   向きつきで求める(Wadhwa ら 2014 の方法の考え方)。小さな区画ごとに、模様の強いほど重くしてまとめる。
//   そこから先(候補の選び方、まとめ方、回数の判定)は、breath.mjs を使う。拡大した映像は作らない。
import { BR, analyze } from "./breath.mjs";
import { laplacian } from "./pyramid.mjs";

export const PHASE = {        // ★ すべて仮の値
  levels: 3,                  // 使う段の数
  block: 8,                   // 区画の大きさ(その段の画素で 8 × 8)
  minInBlock: 16,             // 区画の中の、対象の画素の下限
  top: 30,                    // 段ごとに、模様の強い区画を、この数まで使う
  minBlocks: 4,               // 対象の区画がこれより少ないと、測らない
  ampMin: 0.004,              // まとめた波の大きさの下限(ラジアン)
};

// 横と縦の Riesz 変換の近似(となりの画素の差の半分)
export function riesz(data, w, h) {
  const r1 = new Float32Array(w * h), r2 = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w, up = (y > 0 ? y - 1 : y) * w, down = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      r1[r + x] = (data[r + (x < w - 1 ? x + 1 : x)] - data[r + (x > 0 ? x - 1 : x)]) / 2;
      r2[r + x] = (data[down + x] - data[up + x]) / 2;
    }
  }
  return { l: data, r1, r2 };
}

// 1つの画素の、前のコマからの位相の変化(向きつき。右と下への動きが正)と、重み(模様の強さの2乗)
export function phaseStep(now, prev, i) {
  const l = now.l[i], a = now.r1[i], b = now.r2[i], pl = prev.l[i], pa = prev.r1[i], pb = prev.r2[i];
  const real = l * pl + a * pa + b * pb, x = a * pl - l * pa, y = b * pl - l * pb;
  const v = Math.hypot(x, y), weight = Math.hypot(real, v);
  if (!(v > 1e-12)) return { x: 0, y: 0, weight };
  const phi = Math.atan2(v, real);
  return { x: (phi * x) / v, y: (phi * y) / v, weight };
}

// 1つの枠の、1回の測定。w, h: 切り出した画像の大きさ。accept(x, y): 使ってよい場所(切り出しの中の位置)
export function createPhase(w, h, accept, opt = PHASE) {
  const blocks = [];          // { level, pixels: [画素の番号] }
  for (let l = 0, lw = w, lh = h; l < opt.levels; l++, lw = (lw + 1) >> 1, lh = (lh + 1) >> 1) {
    for (let by = 0; by < lh; by += opt.block) {
      for (let bx = 0; bx < lw; bx += opt.block) {
        const pixels = [];
        for (let y = by; y < Math.min(lh, by + opt.block); y++) for (let x = bx; x < Math.min(lw, bx + opt.block); x++) if (accept(x * 2 ** l, y * 2 ** l)) pixels.push(y * lw + x);
        if (pixels.length >= opt.minInBlock) blocks.push({ level: l, pixels });
      }
    }
  }
  const total = blocks.length, usable = total >= opt.minBlocks;
  const frames = [], strength = new Float64Array(total), sumX = new Float64Array(total), sumY = new Float64Array(total);
  let prev = null;

  // gray: 切り出した画像の明るさ。t: 秒。away: 顔がずれた、または見えないコマ
  function add(t, gray, away = false) {
    const now = laplacian(gray, w, h, opt.levels).bands.map((band) => riesz(band.data, band.w, band.h));
    if (prev) {
      for (let n = 0; n < total; n++) {
        const { level, pixels } = blocks[n];
        let x = 0, y = 0, weight = 0;
        for (const i of pixels) { const s = phaseStep(now[level], prev[level], i); x += s.weight * s.x; y += s.weight * s.y; weight += s.weight; }
        if (weight > 1e-9) { sumX[n] += x / weight; sumY[n] += y / weight; }
        strength[n] += weight / pixels.length;
      }
    }
    prev = now;
    frames.push({ t, away, x: Float32Array.from(sumX), y: Float32Array.from(sumY) });
  }

  // 段ごとに、模様の強い区画を選ぶ
  function pick() {
    const chosen = [], counts = [];
    for (let l = 0; l < opt.levels; l++) {
      const list = blocks.map((b, n) => n).filter((n) => blocks[n].level === l).sort((a, b) => strength[b] - strength[a]).slice(0, opt.top);
      counts.push(list.length); chosen.push(...list);
    }
    return { chosen, counts };
  }

  // 返り値: breath.mjs の analyze の結果 + pixels(対象の区画の数と、使った数)
  function result() {
    const { chosen, counts } = pick(), ok = new Uint8Array(chosen.length).fill(1);
    const samples = frames.map((f) => ({ t: f.t, x: chosen.map((n) => f.x[n]), y: chosen.map((n) => f.y[n]), ok, moved: f.away, away: f.away }));
    return { ...analyze(samples, { ...BR, ampMin: opt.ampMin, average: true }), pixels: { total, used: chosen.length, levels: counts } };
  }

  return { total, usable, add, result, get frames() { return frames.length; } };
}
