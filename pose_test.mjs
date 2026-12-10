// pose_test.mjs — 姿勢の点を、画面に出す形にする計算の試験。  実行: node pose_test.mjs
import { posePoints, poseText } from "./pose.mjs";
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const body = (change = {}) => Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: 0.5, visibility: 0.1, ...(i === 11 ? { x: 0.7, y: 0.6, visibility: 0.9 } : i === 12 ? { x: 0.3, y: 0.62, visibility: 0.3 } : {}), ...change[i] }));
const p = posePoints(body({ 0: { visibility: 0.9 } }), 1000, 500), at = (side, list = p) => list.find((q) => q.side === side);
check("P1 本人の左肩は 11 番、右肩は 12 番。位置は映像の画素", at("left").x === 700 && at("left").y === 300 && at("right").x === 300 && at("right").y === 310, JSON.stringify(p));
check("P2 肩は見え具合が低くても出す(塗らない点)。ほかの点は、見えている時だけ", at("left").sure && !at("right").sure && p.length === 3 && p[0].i === 0 && p[0].head, JSON.stringify(p));
const out = posePoints(body({ 11: { x: 1.2 } }), 1000, 500);
check("P3 画面の外の肩は出さず、そのことを文で出す", !at("left", out) && poseText(out) === "姿勢の点: 右肩 見え具合 30% / 左肩 画面の外", poseText(out));
check("P4 体が無い時と、まだ調べていない時", posePoints(null, 10, 10).length === 0 && /見つかりません/.test(poseText([])) && poseText(null) === "姿勢の点: —");
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
