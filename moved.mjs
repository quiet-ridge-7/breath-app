// moved.mjs — 「大きく動いた時間が多すぎます」の判定に使う量の、まとめと、グラフの描き方。
//   除くのは、次のコマの前後1秒: 点が1コマで大きく動いた / 点を半分より多く見失った / 顔の枠がずれた(映像が1秒以上止まった所も)
import { BR, badFrames } from "./breath.mjs";
import { TR } from "./track.mjs";
import { LOCK } from "./guide.mjs";

export const MOVED = {
  step: TR.jumpPx,        // 点の、1コマの動き(中央値。画素)
  lost: 0.5,              // 見失った点の割合
  shift: LOCK.releaseK,   // 顔の枠のずれ(首の枠の幅を 1 とする)
  total: BR.movedMax,     // 除いた時間の割合の上限
};

// samples: [{ t, step, lostShare, shift(顔が見えない時は null), moved, away, jumped, mostlyLost }]
export function movedData(samples) {
  const bad = badFrames(samples), t0 = samples.length ? samples[0].t : 0, n = samples.length;
  const share = (f) => (n ? samples.filter(f).length / n : 0), spans = [];
  samples.forEach((s, i) => {
    if (!bad[i]) return;
    const t = s.t - t0, last = spans[spans.length - 1];
    if (last && i > 0 && bad[i - 1]) last[1] = t; else spans.push([t, t]);
  });
  const ratio = n ? bad.reduce((a, v) => a + v, 0) / n : 0;
  return {
    t: samples.map((s) => s.t - t0), step: samples.map((s) => s.step || 0), lost: samples.map((s) => s.lostShare || 0), shift: samples.map((s) => s.shift),
    spans, ratio, over: ratio > MOVED.total, causes: { away: share((s) => s.away), jumped: share((s) => s.jumped), lost: share((s) => s.mostlyLost) },
  };
}

const pct = (v) => Math.round(100 * v) + "%";
// 1つの測定先の、まとめの文
export function movedLine(name, d) {
  return name + ": 除いた時間 " + pct(d.ratio) + (d.over ? "(上限 " + pct(MOVED.total) + " を超えた)" : "")
    + " / 原因のコマ 点の動き " + pct(d.causes.jumped) + "、見失い " + pct(d.causes.lost) + "、顔のずれ " + pct(d.causes.away);
}

function frame(g, W, H, sec) {
  g.clearRect(0, 0, W, H); g.setLineDash([]);
  g.strokeStyle = "#2c3746"; g.fillStyle = "#9aa8ba"; g.font = "13px sans-serif"; g.lineWidth = 1;
  for (let s = 0; s <= sec; s += 10) { const x = (s / sec) * (W - 1); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); g.fillText(s + "秒", Math.min(W - 30, x + 3), H - 5); }
}

// 量のグラフ。list: [{ color, t, v }](v が null は、いちばん上に)。limit: しきい値。full: 上端の値(なければ、値に合わせる)
export function drawAmount(canvas, list, limit, label, sec, full = null) {
  const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  frame(g, W, H, sec);
  const max = Math.max(0, ...list.flatMap((s) => s.v.filter((v) => v != null)));
  const top = full ?? Math.max(limit * 2, Math.min(max * 1.1, limit * 6)), py = (v) => H - 20 - (Math.min(v ?? top, top) / top) * (H - 36);
  for (const s of list) {
    g.strokeStyle = s.color; g.lineWidth = 1.5; g.beginPath();
    s.v.forEach((v, i) => { const x = (s.t[i] / sec) * (W - 1); if (i) g.lineTo(x, py(v)); else g.moveTo(x, py(v)); });
    g.stroke();
  }
  g.strokeStyle = "#ff5252"; g.lineWidth = 2; g.setLineDash([8, 5]); g.beginPath(); g.moveTo(0, py(limit)); g.lineTo(W, py(limit)); g.stroke(); g.setLineDash([]);
  g.fillStyle = "#ff8a80"; g.font = "bold 13px sans-serif"; g.fillText("しきい値 " + label(limit), 6, py(limit) - 4);
  if (list.length) { const text = "最大 " + label(max) + (max > top ? "(上端を超えた)" : ""); g.fillStyle = "#e6edf5"; g.fillText(text, W - g.measureText(text).width - 6, 13); }
}

// 除いた時間の帯。rows: [{ name, color, data }]
export function drawSpans(canvas, rows, sec) {
  const height = Math.max(1, rows.length) * 24 + 20;
  if (canvas.height !== height) canvas.height = height;
  const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  frame(g, W, H, sec);
  rows.forEach(({ name, color, data }, i) => {
    const y = i * 24 + 3;
    g.fillStyle = "#1d2632"; g.fillRect(0, y, W, 18);
    g.fillStyle = "#ff5252";
    for (const [from, to] of data.spans) g.fillRect((from / sec) * (W - 1), y, Math.max(2, ((to - from) / sec) * (W - 1)), 18);
    const text = name + " " + pct(data.ratio) + (data.over ? " 超過" : "");
    g.font = "bold 13px sans-serif"; g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,0.8)"; g.strokeText(text, 6, y + 14); g.fillStyle = color; g.fillText(text, 6, y + 14);
  });
}
