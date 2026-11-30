// shoulder_test.mjs — 肩の線の計算の試験(作り物の画像と、作り物の切り分けの結果)。  実行: node shoulder_test.mjs
import { personMask, searchBox, coarseLine, findSide, shoulderText, bandRegion, holdBands, bandText, SHOULDER } from "./shoulder.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const VW = 640, VH = 480, face = { chin: { x: 320, y: 230 }, fh: 150, fw: 120 };
// 肩の本当の線: 首から外へ、なだらかに下がる
const truth = (x) => 260 + Math.max(0, Math.abs(x - 320) - 60) * 0.35;
// 部品の結果は粗い(256 × 144)。offset: おおよその位置のずれ(画素)
function makeMask({ offset = 0, invert = false, head = false } = {}) {
  const w = 256, h = 144, data = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = ((i + 0.5) * VW) / w, y = ((j + 0.5) * VH) / h;
    const person = y >= truth(x) + offset || (Math.abs(x - 320) < 62 && y > 60) || (head && x < 260);
    data[j * w + i] = person !== invert ? 0.95 : 0.05;
  }
  return { data, w, h };
}
const makeGray = (box, bg = 200, fg = 60) => Float32Array.from({ length: box.w * box.h }, (_, i) => { const x = box.x + (i % box.w), y = box.y + Math.floor(i / box.w); return y >= truth(x) ? fg : bg; });
const worst = (points) => Math.max(...points.map((p) => Math.abs(p.y - truth(p.x))));
const right = searchBox(face, "right", VW, VH), left = searchBox(face, "left", VW, VH);

check("S1 探す範囲: 右肩は映像の左側、左肩は右側。首の外側から", right.x + right.w <= 320 - 60 && left.x >= 320 + 60 && right.y === 200 && right.h > 200, JSON.stringify([right, left]));
check("S2 範囲が画面の外の時は null", searchBox({ chin: { x: 20, y: 230 }, fh: 150, fw: 120 }, "right", VW, VH) === null);
for (const side of ["right", "left"]) {
  const box = side === "right" ? right : left;
  const a = findSide(makeMask({ offset: 6 }), makeGray(box), box, VW, VH);
  check("S3 " + side + ": おおよその位置が 6 画素ずれていても、境目に合わせる(ずれ 3 画素以内)、実線", a.points && a.sure && worst(a.points) <= 3 && a.points.length > 20, a.points ? worst(a.points).toFixed(1) + " " + a.why : a.why);
}
{
  const a = findSide(makeMask(), new Float32Array(right.w * right.h).fill(120), right, VW, VH);
  check("S4 明るさの境目がない時は、部品のおおよその線を点線にする", a.points && !a.sure && /境目がはっきりしません/.test(a.why) && worst(a.points) <= 10, JSON.stringify([a.why, a.points && worst(a.points)]));
  const none = findSide({ data: new Float32Array(256 * 144), w: 256, h: 144 }, makeGray(right), right, VW, VH);
  check("S5 人が見つからない列ばかりの時は、線を出さない(画面の下か外)", none.points === null && /画面の下か外/.test(none.why), none.why);
  const hidden = findSide(makeMask({ head: true }), makeGray(right), right, VW, VH);
  check("S6 上端がもう人の時は、線を出さない(隠れている)", hidden.points === null && /隠れて/.test(hidden.why), hidden.why);
}
{
  const nose = { x: 320, y: 180 }, same = personMask(makeMask(), nose, VW, VH), flipped = personMask(makeMask({ invert: true }), nose, VW, VH);
  const at = (m, x, y) => m.data[Math.floor((y / VH) * m.h) * m.w + Math.floor((x / VW) * m.w)];
  check("S7 部品の結果が背景の確からしさでも、顔の位置の値で、人の確からしさにそろえる", at(same, 320, 180) > 0.5 && at(flipped, 320, 180) > 0.5 && at(flipped, 100, 100) < 0.5);
  check("S8 おおよその線は、列ごとの、人に変わる高さ(ずれ 8 画素以内)", worst(coarseLine(makeMask(), right, VW, VH).points) <= 8);
}
{
  const t = shoulderText({ right: { points: [1], sure: true, why: "" }, left: { points: null, why: "肩が、画面の下か外にあるようです" } });
  check("S9 表示の文", t === "肩の線: 右 実線 / 左 なし(肩が、画面の下か外にあるようです)" && shoulderText(null) === "肩の線: —" && /右 点線\(境目/.test(shoulderText({ right: { points: [1], sure: false, why: "境目がはっきりしません" }, left: null })), t);
}
for (const side of ["right", "left"]) {
  const box = side === "right" ? right : left, found = findSide(makeMask(), makeGray(box), box, VW, VH), b = bandRegion(side, found, face);
  const d = b.line.map((p) => Math.abs(p.x - 320) / 120);
  check("S10 " + side + ": 肩の領域は、顔の幅の 0.8〜1.5 倍外側の線を、顔の高さの 0.12 倍ずつ広げた帯", b && Math.min(...d) >= 0.8 && Math.max(...d) <= 1.5 && Math.min(...d) < 0.85 && Math.max(...d) > 1.45 && b.half === 18 && b.sure === found.sure && worst(b.line) <= 3, JSON.stringify([Math.min(...d), Math.max(...d), b?.half]));
}
check("S11 線がない時、範囲に点が足りない時は、領域なし", bandRegion("right", { points: null }, face) === null && bandRegion("right", null, face) === null && bandRegion("right", { points: [{ x: 240, y: 270 }], sure: true }, face) === null);
{
  const weak = { sure: false, id: 1 }, strong = { sure: true, id: 2 }, other = { sure: true, id: 3 };
  const of = (b) => ({ right: { band: b }, left: null });
  const a = holdBands({}, of(weak), true), b = holdBands(a, of(strong), true), c = holdBands(b, of(other), true), d = holdBands(c, null, true), e = holdBands(d, of(other), false);
  check("S12 固定中は最初の帯を残す(参考は実線に一度だけ入れ替え)。解除で消える", a.right.id === 1 && b.right.id === 2 && c.right.id === 2 && d.right.id === 2 && !e.right, JSON.stringify([a, b, c, d, e]));
  check("S13 領域の表示の文", bandText({ right: strong, left: null }, true) === "肩の領域: 右 固定 / 左 なし" && bandText({ right: weak, left: weak }, false) === "肩の領域: 右 追従(参考) / 左 追従(参考)");
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
