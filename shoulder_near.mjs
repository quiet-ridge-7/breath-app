// shoulder_near.mjs — 姿勢の部品の「肩の点」から、肩の線を探す。画面を使わない。
//   肩の点の横の位置で、線(左右につながる明るさの境目)を全部探し、肩の点とあごの中間の高さに一番近い線を使う
//   探す高さ: 肩の点から、あごを通り、さらに同じ幅だけ上まで(顔を前に出すと、あごが肩の線より下がるため)
//   線を見分ける時は肩の点の左右を見るが、帯(測る範囲)にするのは、肩の点より内側(首側)だけ
import { SHOULDER, SIDES, refineLine, cutArm } from "./shoulder.mjs";
export const NEAR = {   // ★ すべて仮の値
  halfK: 0.35,          // 肩の点の左右に、顔の幅の何倍まで線をたどるか。帯の幅も、内側へこの長さ
  coreK: 0.1,           // 線の強さを見る、肩の点の左右の幅(顔の幅の何倍)
  bendK: 0.08,          // 線をたどる時に、まっすぐな目安から外れてよい高さ(顔の高さの何倍)
  slope: 0.3,           // 肩の線の、外へ向かう下がり方の目安
  weakRate: 0.3,        // 範囲の中の一番強い線の、この割合より弱い線(服の細かいしわなど)は、候補にしない
  minCover: 0.4,        // 実線にする、切り分けの部品の線と合う列の割合の下限
  minWideK: 0.2,        // 肩の点とあごの高さの差が、顔の高さのこの倍より小さい時(あごが大きく下がった時)は、この幅とみなす
  minOut: 0.4,          // 肩の点が、あごから顔の幅のこの倍より外側にない時(横向きなど)は、使わない
};

// 肩の点(pose.mjs の点)から、探す高さの範囲(top〜bottom)と、肩の点とあごの中間(y)を決める。自信が低い時や、位置がおかしい時は null(今までの方法で探す)
export function shoulderTarget(point, face, opt = NEAR) {
  if (!point?.sure || !point.side) return null;
  if ((SIDES[point.side] * (point.x - face.chin.x)) / face.fw < opt.minOut) return null;
  const wide = Math.max(point.y - face.chin.y, face.fh * opt.minWideK);
  return { side: point.side, x: point.x, y: point.y - wide / 2, top: point.y - 2 * wide, bottom: point.y };
}

const bend = (face, opt) => Math.max(8, Math.round(face.fh * opt.bendK));

// 切り出す範囲(映像の画素の四角)。画面の中に十分に入らない時は null
export function nearBox(target, face, vw, vh, opt = NEAR) {
  const half = face.fw * opt.halfK, more = half * opt.slope + bend(face, opt) + 4;
  const x = Math.max(0, Math.round(target.x - half)), y = Math.max(0, Math.round(target.top - more));
  const w = Math.min(vw, Math.round(target.x + half)) - x, h = Math.min(vh, Math.round(target.bottom + more)) - y;
  return Math.min(w, half) >= SHOULDER.step * (SHOULDER.minPoints + 1) && h >= 20 && target.x < vw && target.y < vh ? { x, y, w, h } : null;
}

// 肩の点から左右へたどり、急になる所(外側は腕、内側は首)より先を除く。返り値は x の順
export function trimSteep(points, target, face) {
  const out = (p) => SIDES[target.side] * (p.x - target.x), flip = (p) => ({ ...p, y: -p.y });
  const outer = cutArm(points.filter((p) => out(p) >= 0).sort((a, b) => out(a) - out(b)), face);
  const inner = cutArm(points.filter((p) => out(p) < 0).sort((a, b) => out(b) - out(a)).map(flip), face).map(flip);
  return [...outer, ...inner].sort((a, b) => a.x - b.x);
}

const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
const closest = (points, x) => points.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));

// 高さ y0 を通る、まっすぐな目安の線
function straight(box, target, y0, opt) {
  const list = [];
  for (let x = box.x + 1; x < box.x + box.w - 1; x += SHOULDER.step) list.push({ x, y: Math.round(y0 + SIDES[target.side] * (x - target.x) * opt.slope) });
  return list;
}

// 範囲の中の線を全部探す。返り値: [{ y: 肩の点の横での高さ, strength, points }](中間に近い順)
export function linesBetween(gray, box, target, face, vw, opt = NEAR) {
  const core = (p) => Math.abs(p.x - target.x) <= Math.max(face.fw * opt.coreK, SHOULDER.step * 1.5), lines = [];
  const edge = (p) => { const j = p.y - box.y, i = p.x - box.x; return j < 2 || j >= box.h - 2 ? 0 : Math.abs(gray[(j + 2) * box.w + i] - gray[(j - 2) * box.w + i]); };
  const from = Math.ceil(target.top), to = Math.floor(target.bottom), power = [];
  for (let y = from - 1; y <= to + 1; y++) { const e = straight(box, target, y, opt).filter(core).map(edge); power.push(e.reduce((s, v) => s + v, 0) / (e.length || 1)); }
  for (let y = from; y <= to; y++) {
    const k = y - from + 1, guess = straight(box, target, y, opt);
    if (guess.some((p) => p.y < box.y || p.y >= box.y + box.h)) continue;   // 画面の端で、切り出しからはみ出す高さ
    if (power[k] < SHOULDER.minEdge || power[k] < power[k - 1] || power[k] <= power[k + 1]) continue;   // 肩の点の近くで、境目の山になっている高さだけ
    const points = refineLine(guess, gray, box, vw, { ...SHOULDER, radius: bend(face, opt) }), here = closest(points, target.x).y;
    if (Math.abs(here - y) > 4 || here < target.top || here > target.bottom) continue;   // たどるうちに、別の線へ移ったもの
    if (points.filter((p) => p.edge >= SHOULDER.minEdge).length < points.length * SHOULDER.minStrong) continue;   // 左右につながらない
    if (!lines.some((l) => Math.abs(l.y - here) <= 2)) lines.push({ y: here, strength: median(points.filter(core).map((p) => p.edge)), points });
  }
  const best = Math.max(0, ...lines.map((l) => l.strength));
  return lines.filter((l) => l.strength >= best * opt.weakRate).sort((a, b) => Math.abs(a.y - target.y) - Math.abs(b.y - target.y));
}

// 片側の線と帯。mask: 人の確からしさ、gray: box の明るさ。返り値の形は、今までの方法(findSide + bandRegion)と同じで、target と lines(候補の数)が付く
//   選んだ線が、切り分けの部品の線とも合えば実線、合わなければ参考の点線。線が1本も無い時は、中間の高さの線(参考)
export function findNear(mask, gray, box, target, face, vw, vh, opt = NEAR) {
  const lines = linesBetween(gray, box, target, face, vw, opt), gap = Math.max(8, Math.round((2 * vw) / SHOULDER.maskCells));
  // 切り分けの部品とも合うか: 線のすぐ上が背景で、すぐ下が人の列が、十分にあるか(範囲の上の方に髪があっても、影響しない)
  const person = (x, y) => mask.data[Math.max(0, Math.min(mask.h - 1, Math.floor((y * mask.h) / vh))) * mask.w + Math.min(mask.w - 1, Math.floor((x * mask.w) / vw))] >= 0.5;
  const agrees = (points) => points.filter((p) => !person(p.x, p.y - gap) && person(p.x, p.y + gap)).length >= points.length * opt.minCover;
  const tries = [...lines.map((l) => ({ points: l.points, why: agrees(l.points) ? "" : "人と背景の切り分けとは合いません" })), { points: straight(box, target, target.y, opt), why: "線がないので、肩の点とあごの中間です" }];
  for (const { points, why } of tries) {
    const line = trimSteep(points.map((p) => ({ x: p.x, y: p.y })), target, face).filter((p) => SIDES[target.side] * (p.x - target.x) <= 0);
    if (line.length >= SHOULDER.minPoints) return { points: line, sure: !why, why, target, lines: lines.length, band: { line: line.map((p) => ({ ...p })), half: face.fh * SHOULDER.bandHalfK, sure: !why, posed: true } };
  }
  return { points: null, sure: false, why: "肩の点の近くで、線が見つかりません", target, lines: lines.length, band: null };
}
