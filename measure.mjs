// measure.mjs — 呼吸の測定(M1)の、画面を使わない部分。回数の計算は breath.mjs。
import { BR } from "./breath.mjs";
import { SIDE_NAMES } from "./shoulder.mjs";
import { SH_TRACK } from "./shoulder_track.mjs";
import { BRIDGE } from "./nose.mjs";
export const MEASURE = {      // ★ すべて仮の値
  seconds: 15,
  prepare: 3,                 // ボタンを押してから、測り始めるまでの準備の秒数(この間は、計算に使わない)
  minPoints: 5,               // 枠の中の点がこれより少ないと、その枠は測らない
  maxPoints: 80, grid: 14, minDist: 5,
  liveAfter: 6,               // この秒数がたってから、途中の波形を出す
};
export const KEYS = ["neck", "notch"];

// 線の、横の位置 x での高さ。線の横の範囲の外は、端の高さ
export function lineAt(line, x) {
  if (!line?.length) return null;
  if (x <= line[0].x) return line[0].y;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    if (x <= b.x) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
  }
  return line[line.length - 1].y;
}

// 点を選んでよいかの判定(枠の中で、襟の線より上)。cut: 切り出した画像の位置(映像の画素)。x, y は切り出しの中の位置
export function pointFilter(box, cut, line) {
  return (x, y) => {
    const vx = cut.x + x, vy = cut.y + y;
    if (vx < box.x || vx > box.x + box.w || vy < box.y || vy > box.y + box.h) return false;
    const limit = lineAt(line, vx);
    return limit === null || vy < limit;
  };
}

// 開始の時の注意(襟の線の状態)
export function lineWarning(line, sure) {
  if (!line?.length) return "襟の線がないため、枠の中のすべての点を使いました";
  return sure ? "" : "襟の線が参考(点線)です。点の選び方が間違っている可能性があります";
}

// 肩の帯の中か(射影で使う場所)。band: { line, half }。cut: 切り出した画像の位置。x, y は切り出しの中の位置
export function bandFilter(band, cut) {
  const line = [...band.line].sort((a, b) => a.x - b.x), from = line[0].x, to = line[line.length - 1].x;
  return (x, y) => {
    const vx = cut.x + x, vy = cut.y + y;
    return vx >= from && vx <= to && Math.abs(vy - lineAt(line, vx)) <= band.half;
  };
}

// 鼻すじの円をまとめて囲む四角の中か(射影で使う場所)
export function circlesFilter(circles, cut) {
  const x0 = Math.min(...circles.map((c) => c.x - c.r)), x1 = Math.max(...circles.map((c) => c.x + c.r));
  const y0 = Math.min(...circles.map((c) => c.y - c.r)), y1 = Math.max(...circles.map((c) => c.y + c.r));
  return (x, y) => cut.x + x >= x0 && cut.x + x <= x1 && cut.y + y >= y0 && cut.y + y <= y1;
}

// 回数の表示。合格は「(判定)」、基準に合わないが山がある時は「(参考)」。波が作れない時は「測れません」
export const FAST_LABEL = Math.round(BR.hi * 60) + "回以上";   // 回数を出す範囲より速い動きが、いちばん強い時
export function rateLabel(r) {
  if (r?.fast) return FAST_LABEL;
  if (r?.ok) return r.bpm.toFixed(1) + "(判定)";
  return r && r.rough != null && r.wave?.length !== 0 ? r.rough.toFixed(1) + "(参考)" : "測れません";
}

// 手ぶれを補正した回数は、いつも「(参考)」
export const fixedLabel = (r) => (r?.fast ? FAST_LABEL : r?.rough != null && r.wave?.length !== 0 ? r.rough.toFixed(1) + "(参考)" : "測れません");

// 波形の欄の最初に出す、回数のまとめ(測定の後だけ。平均の判定がある時に使う)
export function summaryText(result) {
  const one = (r) => rateLabel(r) + (r && !r.ok && !r.fast && r.message ? " 理由: " + r.message : "");
  const half = (v) => (v == null ? "—" : v.toFixed(1));
  const q = result.quality;
  return "今の判定: " + one(result) + "。" + (result.avg ? "スペクトル平均: " + one(result.avg) + "。" : "")
    + (result.sine ? "正弦波フィット: " + rateLabel(result.sine) + "。" : "")
    + (q.halfA != null || q.halfB != null ? "前半 " + half(q.halfA) + " / 後半 " + half(q.halfB) + " 回(参考)。" : "");
}

// 波形の欄の説明。count: 選んだ点の数(測定していなければ null)、result: analyze の結果(まだなら null)
export function waveText(count, result = null) {
  if (count === null) return "測定していません";
  const head = "使った点 " + count + " 個";
  if (count < MEASURE.minPoints) return "波を作れません: 点が少なすぎます(" + MEASURE.minPoints + " 個以上が必要)。" + head;
  if (!result) return head + "。波形は、開始の " + MEASURE.liveAfter + " 秒後から出ます";
  const q = result.quality;
  const pct = (v) => Math.round(v * 100) + "%";
  const summary = result.avg ? summaryText(result) : "";
  const detail = head + " / 8割以上追えた点 " + q.tracked + " 個 / 周期のはっきりした動き " + q.used + " 本(" + BR.minSel + " 本以上が必要)/ 大きく動いた時間 " + pct(q.moved);
  if (!result.wave.length) {
    const why = result.duration < 5 ? "測定が短すぎます"
      : q.tracked === 0 ? "8割以上追えた点がありません"
      : q.moved > BR.movedMax ? "大きく動いた時間が多すぎます" : "点の動きが見つかりません";
    return summary + "波を作れません: " + why + "。" + detail;
  }
  if (result.reference) return summary + (q.unfiltered ? "参考(灰色): ほとんどの区間が「大きく動いた」ため、除かずに計算しました。頭の動きかもしれません。" : "参考(灰色): はっきりした動きが足りません。呼吸ではない揺れかもしれません。") + detail;
  return summary + detail;
}

// 縦の射影の波形の欄の説明。total: 使える帯の数(測定していなければ null)、result: 結果(まだなら null)
export function projectionText(total, result = null) {
  if (total === null) return "測定していません";
  if (total < BR.minSel) return "波を作れません: 使える帯が少なすぎます(" + total + " 本。" + BR.minSel + " 本以上が必要)";
  if (!result) return "対象の帯 " + total + " 本。波形は、測定の終わりに計算します";
  const q = result.quality, pct = (v) => Math.round(v * 100) + "%";
  const note = !result.wave.length ? "波を作れません: 上下のずれが見つからないか、時間が足りません。"
    : result.reference ? (q.unfiltered ? "参考(灰色): ほとんどの区間で顔がずれていたため、除かずに計算しました。頭の動きかもしれません。" : "参考(灰色): はっきりした動きが足りません。呼吸ではないかもしれません。") : "";
  return summaryText(result) + note + "対象の帯 " + total + " 本 / 周期のはっきりした動き " + q.used + " 本(" + BR.minSel + " 本以上が必要)/ 大きく動いた時間 " + pct(q.moved);
}

// 肩の線の波形の欄の説明。count: 追う列の数(測定していなければ null。帯がなければ 0)、result: 結果(まだなら null)
export function shoulderWaveText(count, result = null) {
  if (count === null) return "測定していません";
  if (count < SH_TRACK.minColumns) return "波を作れません: 肩の領域がないか、境目のはっきりした列が少なすぎます(" + count + " 列)";
  if (!result) return "追う列 " + count + " 列。波形は、測定の終わりに計算します";
  const q = result.quality, pct = (v) => Math.round(v * 100) + "%";
  const note = !result.wave.length ? "波を作れません: 境目の動きが見つからないか、追えた列がありません。"
    : result.reference ? (q.unfiltered ? "参考(灰色): ほとんどの区間が「大きく動いた」ため、除かずに計算しました。" : "参考(灰色): はっきりした動きが足りません。呼吸ではない揺れかもしれません。") : "";
  return summaryText(result) + note + "使った列 " + count + " 列 / 8割以上追えた列 " + q.tracked + " 列 / 周期のはっきりした動き " + q.used + " 本(" + BR.minSel + " 本以上が必要)/ 大きく動いた時間 " + pct(q.moved);
}

// 鼻すじの文。n: { kind, count(点), refs(基準の点), usable, found(場所が決まったか) }
export const EXTRA_TEXT = {
  bridge: { head: (n) => "鼻すじの点 " + n.count + " 個", need: BRIDGE.minPoints + " 個以上が必要", short: (n) => "鼻すじの点 " + n.count + " 個" },
};
const extraWhy = (n) => (!n.found ? "顔が小さすぎるか、画面からはみ出しています" : "点が少なすぎます(" + EXTRA_TEXT[n.kind].need + ")。" + EXTRA_TEXT[n.kind].head(n));
// 鼻先と、鼻すじの上の方の、上下の差。いつも参考。動きが小さすぎるか、そろわない時は、数字を出さない
export const nodText = (r) => "鼻先との差: " + (r?.fast ? FAST_LABEL : r && r.reason !== "none" && r.rough != null ? r.rough.toFixed(1) + "(参考)" : "はっきりしません");

// 波形の欄の説明(測定していなければ n は null)
export function extraWaveText(n, result = null) {
  if (!n) return "測定していません";
  const head = EXTRA_TEXT[n.kind].head(n);
  if (!n.usable) return "波を作れません: " + extraWhy(n);
  if (!result) return head + "。波形は、開始の " + MEASURE.liveAfter + " 秒後から出ます";
  const q = result.quality, pct = (v) => Math.round(v * 100) + "%";
  const note = !result.wave.length ? "波を作れません: 動きが見つからないか、追えた点がありません。"
    : result.reference ? (q.unfiltered ? "参考(灰色): ほとんどの区間が「大きく動いた」ため、除かずに計算しました。" : "参考(灰色): はっきりした動きが足りません。呼吸ではない揺れかもしれません。") : "";
  return (result.avg ? summaryText(result) : "") + note + head + " / 8割以上追えた点 " + q.tracked + " 個 / 周期のはっきりした動き " + q.used + " 本(" + BR.minSel + " 本以上が必要)/ 大きく動いた時間 " + pct(q.moved);
}

// 呼吸数のカード。entry: { ...n, result, nod(鼻すじだけ) }
export function extraResultText(entry) {
  if (!entry) return { main: "—", note: "" };
  if (!entry.result) return { main: "測れません", note: extraWhy(entry) };
  return { main: rateLabel(entry.result), note: (entry.result.fast ? "速い動きがいちばん強いです。" : entry.result.ok ? "" : "理由: " + entry.result.message + "。") + EXTRA_TEXT[entry.kind].short(entry) + (entry.kind === "bridge" ? "。" + nodText(entry.nod) : "") };
}

// 比較の表の1マス。オフで測った時も「—」
export function compareExtra(last, kind, row) {
  if (!last?.extras?.[kind]) return "—";
  const result = last.extras[kind].result, fixed = last.fix?.extras?.[kind];
  const text = result ? rateLabel(row === "now" ? result : result[row]) : "測れません";
  return fixed ? text + "\n補正 " + fixedLabel(row === "now" ? fixed : fixed[row]) : text;
}

// スペクトルのグラフの山の数値。avg: 平均の判定の結果。山がなければ ""
export function peakLabel(name, avg) {
  if (avg?.fast) return name + " " + FAST_LABEL;
  if (!avg || avg.rough == null) return "";
  return name + " " + avg.rough.toFixed(1) + "回/分(" + (avg.rough / 60).toFixed(2) + " Hz)" + (avg.ok ? "" : " 参考");
}

// 比較の表の「肩の線」の1マス(右と左の2行)
export function compareShoulderProj(last, row) {
  if (!last) return "—";
  return (last.sides || Object.keys(SIDE_NAMES)).map((side) => {
    const result = last.sideProj?.[side], fixed = last.fix?.extras?.[side + "Proj"];
    const text = SIDE_NAMES[side] + " " + (result ? rateLabel(row === "now" ? result : result[row]) : "測れません");
    return fixed ? text + "\n" + SIDE_NAMES[side] + "補正 " + fixedLabel(row === "now" ? fixed : fixed[row]) : text;
  }).join("\n") || "—";
}

export function compareBridgeProj(last, row) {
  const result = last?.bridgeProj, fixed = last?.fix?.extras?.bridgeProj;
  if (!result) return last?.extras?.bridge ? "測れません" : "—";
  const text = rateLabel(row === "now" ? result : result[row]);
  return fixed ? text + "\n補正 " + fixedLabel(row === "now" ? fixed : fixed[row]) : text;
}

export function compareShoulder(last, row) {
  if (!last) return "—";
  return (last.sides || Object.keys(SIDE_NAMES)).map((side) => {   // sides: 測った肩
    const result = last.shoulders?.[side], r = row === "now" ? result : result?.[row];
    return SIDE_NAMES[side] + " " + (result ? rateLabel(r) : "測れません");
  }).join("\n") || "—";
}

// 比較の表の1マス(首と上窩の2行)。last: 測定の結果(なければ null)。method: 方法の名前。
// row: "now"(今の判定)、"avg"(スペクトル平均)、"sine"(正弦波フィット)
export function compareText(last, method, row) {
  if (!last) return "—";
  return (last.keys || KEYS).map((key) => {   // keys: 測った枠
    const result = last[key]?.[method], r = row === "now" ? result : result?.[row];
    // 平均の判定と正弦波フィットには波がないので、rough の有無だけで決まる
    const name = key === "neck" ? "首" : "上窩", fixed = last.fix?.[key]?.[method];
    const text = name + " " + (result ? rateLabel(r) : "測れません");
    return fixed ? text + "\n" + name + "補正 " + fixedLabel(row === "now" ? fixed : fixed[row]) : text;
  }).join("\n") || "—";
}

// 1つの枠の結果を、画面の文にする。entry: { count, result }
export function resultText(entry) {
  if (!entry) return { main: "—", note: "" };
  const note = "使った点 " + entry.count + " 個";
  if (!entry.result) return { main: "測れません", note: "点が少なすぎます(" + MEASURE.minPoints + " 個以上が必要)。" + note };
  if (entry.result.fast) return { main: FAST_LABEL, note: "速い動きがいちばん強いです。" + note };
  if (entry.result.ok) return { main: rateLabel(entry.result), note };
  return { main: rateLabel(entry.result), note: "理由: " + entry.result.message + "。" + note };
}
