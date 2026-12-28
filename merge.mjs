// 「まとめの呼吸数」: 測った位置・方法ごとの周波数のスペクトルを、信頼度で重みをつけて1つにまとめ、いちばん高い山を回数にする。
// 画面を使わない。★ 重みとしきい値は、すべて仮の値(実際の呼吸と合わせて、調整する)
import { BR, averageSpectrum, fastPeak, roughPeak } from "./breath.mjs";

export const MERGE = {
  refWeight: 0.5,     // 「参考」(除かずに計算した波など)の重み。1 = 同じ
  weakWeight: 0.7,    // 判定に合格しなかった(弱い、そろわない)結果の重み
  agreeBand: 2.4,     // まとめた回数と、これ(回/分)以内なら「同じ」とみなす
  minUsed: 1,         // 使った結果が、これ未満なら、まとめない(1個だけの時は「参考」)
  minAgreeShare: 0.6, // 「同じ」の割合が、これ以上で、はっきりした数(それ未満は「参考」)
  minAgree: 2,        // 「同じ」が、これ未満なら「参考」
};

export const METHOD_LABEL = { result: "点の動き", proj: "縦の射影" };

// last: state.last(測定の結果)。位置・方法ごとに、{ name, avg } の一覧を返す。
// 補正(手ぶれ)の結果が出ている所は、補正ありだけを使う(同じ位置を二重に数えない)
export function collectItems(last) {
  const items = [], add = (name, r) => { if (r?.avg?.spectrum?.power?.length) items.push({ name, avg: r.avg }); };
  if (!last) return items;
  const place = { neck: "首", notch: "胸骨上窩" };
  for (const key of last.keys || ["neck", "notch"]) {
    if (!last[key]) continue;
    for (const kind of Object.keys(METHOD_LABEL)) add(place[key] + "(" + METHOD_LABEL[kind] + ")", last.fix?.[key]?.[kind] || last[key][kind]);
  }
  const side = { right: "右肩", left: "左肩" };
  for (const s of Object.keys(side)) {
    add(side[s], last.steady?.[s] || last.shoulders?.[s]);
    add(side[s] + "(縦の射影)", last.fix?.extras?.[s + "Proj"] || last.sideProj?.[s]);
  }
  const extra = { bridge: "鼻すじ" };
  for (const k of Object.keys(last.extras || {})) add(extra[k] || k, last.fix?.extras?.[k] || last.extras[k]?.result);
  add("鼻すじ(縦の射影)", last.fix?.extras?.bridgeProj || last.bridgeProj);
  return items;
}

// items: [{ name, avg }]。 戻り値: { rate, level: "ok" | "ref" | "none", used, agree, names(同じ), others(違う), spectrum }
export function mergeRates(items, opt = BR, cfg = MERGE) {
  const list = items.filter((it) => it.avg?.spectrum?.power?.length)
    .map((it) => ({ ...it, sp: it.avg.spectrum, q: Math.max(it.avg.peak || 0, 0.05) * (it.avg.reference ? cfg.refWeight : 1) * (it.avg.ok ? 1 : cfg.weakWeight) }));
  const none = { rate: null, level: "none", used: list.length, agree: 0, names: [], others: [], spectrum: null };
  if (list.length < cfg.minUsed) return none;
  // 40回より速い山がいちばん強い時は、回数を出さない(rate は下限の 40、fast の印を付ける)
  const fast = fastPeak(list.map((it) => ({ sp: it.sp, k: (it.avg.reference ? cfg.refWeight : 1) * (it.avg.ok ? 1 : cfg.weakWeight) })), opt);
  if (fast) {
    const names = list.filter((it) => it.avg.fast).map((it) => it.name), others = list.filter((it) => !it.avg.fast).map((it) => it.name);
    const sure = names.length >= cfg.minAgree && names.length / list.length >= cfg.minAgreeShare;
    return { rate: Math.round(opt.hi * 60), fast: true, peak: fast.bpm, level: sure ? "ok" : "ref", used: list.length, agree: names.length, names, others, spectrum: fast.spectrum };
  }
  const spectrum = averageSpectrum(list, opt), rate = roughPeak(spectrum, opt);
  if (rate === null) return none;
  const mine = (it) => roughPeak(it.sp, opt), near = (it) => { const v = mine(it); return !it.avg.fast && v !== null && Math.abs(v - rate) <= cfg.agreeBand; };
  const names = list.filter(near).map((it) => it.name), others = list.filter((it) => !near(it)).map((it) => it.name);
  const sure = list.some((it) => it.avg.ok && !it.avg.reference) && names.length >= cfg.minAgree && names.length / list.length >= cfg.minAgreeShare;
  return { rate, level: sure ? "ok" : "ref", used: list.length, agree: names.length, names, others, spectrum };
}

export function mergeText(m) {
  if (!m || m.rate === null) return { main: "測れません", note: "使える結果が足りません。測り直してください" };
  if (m.fast) return { main: m.rate + "回以上" + (m.level === "ok" ? "" : "(参考)"), note: "使った結果 " + m.used + " 個のうち " + m.agree + " 個が、" + m.rate + "回より速い動きでした" };
  const main = m.rate.toFixed(1) + (m.level === "ok" ? "" : "(参考)");
  const share = "使った結果 " + m.used + " 個のうち " + m.agree + " 個が同じ回数";
  const note = m.level === "ok" ? share
    : m.used < MERGE.minAgree ? "使った結果は " + m.used + " 個だけです。ほかの位置も選んで測ると、比べられます"
    : share + "。結果がそろいません。測り直してください" + (m.others.length ? "(違う: " + m.others.join("、") + ")" : "");
  return { main, note };
}
