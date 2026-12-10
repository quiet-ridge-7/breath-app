// shoulder.mjs — 肩の線を見つける。画面を使わない、純粋な計算。
//   1) 切り分けの部品の結果から、列ごとに「上から見て、背景が人に変わる高さ」を、おおよその位置にする
//   2) その近くで、明るさの境目が強く、左右につながる1本を選んで、細かい位置にする
export const SHOULDER = {   // ★ すべて仮の値
  innerK: 0.62,             // 探し始める横の位置(あごから、顔の幅の何倍外側か)
  outerK: 1.8,              // 探し終わる横の位置(同じ)
  topK: 0.2,                // 探し始める高さ(あごから、顔の高さの何倍上か)
  bottomK: 1.7,             // 探し終わる高さ(あごから下へ、顔の高さの何倍か)
  step: 4,                  // 列の間隔(映像の画素)
  maskCells: 256,           // 部品が内側で使う、横の画素の数(おおよその位置のずれ幅を決める)
  minPoints: 6,             // 線にする、列の数の下限
  minCover: 0.6,            // 実線にする、見つかった列の割合の下限
  minEdge: 6,               // 境目の強さの下限(明るさの差)
  minStrong: 0.6,           // 実線にする、境目の強い列の割合の下限
  stepCost: 0.8,            // となりの列と高さが違うほど、不利にする
  nearCost: 0.25,           // おおよその位置から離れるほど、不利にする
  maxStep: 10,              // となりの列との、高さの差の上限(画素)
  bandInnerK: 0.8,          // 肩の領域の横の始まり(あごから、顔の幅の何倍外側か)
  bandOuterK: 1.5,          // 肩の領域の横の終わり(同じ)
  bandHalfK: 0.12,          // 肩の領域の高さの半分(線の上下に、顔の高さの何倍)
  armSlope: 1,              // 外へ向かって、これより急に下がる所からは、腕とみなす(1 = 45 度)
  armSpanK: 0.15,           // 傾きを調べる横の長さ(顔の幅の何倍)。短いと、線の細かい揺れで切れる
};
export const SIDES = { right: -1, left: 1 };   // 本人の右肩は、カメラの映像では左側(x が小さい側)
export const SIDE_NAMES = { right: "右", left: "左" };

// 部品の結果が「人」と「背景」のどちらの確からしさかを、顔の位置の値で決めて、人の確からしさにそろえる
export function personMask(mask, nose, vw, vh) {
  const x = Math.min(mask.w - 1, Math.max(0, Math.floor((nose.x / vw) * mask.w))), y = Math.min(mask.h - 1, Math.max(0, Math.floor((nose.y / vh) * mask.h)));
  return mask.data[y * mask.w + x] >= 0.5 ? mask : { ...mask, data: mask.data.map((v) => 1 - v) };
}

// 片側の、探す範囲(映像の画素の四角)。face: guide.mjs の faceFrame の結果
export function searchBox(face, side, vw, vh, opt = SHOULDER) {
  const a = face.chin.x + SIDES[side] * face.fw * opt.innerK, b = face.chin.x + SIDES[side] * face.fw * opt.outerK;
  const x0 = Math.max(0, Math.round(Math.min(a, b))), x1 = Math.min(vw, Math.round(Math.max(a, b)));
  const y0 = Math.max(0, Math.round(face.chin.y - face.fh * opt.topK)), y1 = Math.min(vh, Math.round(face.chin.y + face.fh * opt.bottomK));
  return x1 - x0 >= opt.step * opt.minPoints && y1 - y0 >= 20 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

// おおよその位置: 範囲の上端から下へ見て、人に変わる最初の高さ。上端がもう人の列(髪やフードなど)は、使わない
export function coarseLine(mask, box, vw, vh, opt = SHOULDER) {
  const sx = mask.w / vw, sy = mask.h / vh, points = [];
  let columns = 0, covered = 0, below = 0;
  for (let x = box.x + 1; x < box.x + box.w - 1; x += opt.step) {
    columns++;
    const mx = Math.min(mask.w - 1, Math.floor(x * sx)), at = (y) => mask.data[Math.min(mask.h - 1, Math.floor(y * sy)) * mask.w + mx];
    if (at(box.y) >= 0.5) { covered++; continue; }
    let found = null;
    for (let y = box.y + 2; y < box.y + box.h - 2; y += 2) if (at(y) >= 0.5 && at(y + 2) >= 0.5) { found = y - 1; break; }
    if (found === null) below++; else points.push({ x, y: found });
  }
  return { points, columns, covered, below };
}

// 細かい位置: おおよその位置の近くで、境目が強く、つながる1本を選ぶ(動的計画法)。gray は box の明るさ
export function refineLine(coarse, gray, box, vw, opt = SHOULDER) {
  const radius = opt.radius ?? Math.max(8, Math.round((2 * vw) / opt.maskCells));
  const edgeAt = (x, y) => {
    const cx = x - box.x, cy = y - box.y;
    return cy < 2 || cy >= box.h - 2 ? 0 : Math.abs(gray[(cy + 2) * box.w + cx] - gray[(cy - 2) * box.w + cx]);
  };
  const columns = coarse.map((p) => {
    const list = [];
    for (let y = p.y - radius; y <= p.y + radius; y++) if (y >= box.y && y < box.y + box.h) list.push({ y, edge: edgeAt(p.x, y), own: -edgeAt(p.x, y) + opt.nearCost * Math.abs(y - p.y) });
    return list;
  });
  let prev = columns[0].map((c) => ({ ...c, cost: c.own, from: -1 }));
  const table = [prev];
  for (let i = 1; i < columns.length; i++) {
    const gap = (coarse[i].x - coarse[i - 1].x) / opt.step;   // 列がとんでいる時は、その分、高さの差を許す
    const next = columns[i].map((c) => {
      let best = null, from = -1;
      for (let k = 0; k < prev.length; k++) {
        const d = Math.abs(c.y - prev[k].y), cost = prev[k].cost + opt.stepCost * d + (d > opt.maxStep * gap ? 1000 : 0);
        if (best === null || cost < best) { best = cost; from = k; }
      }
      return { ...c, cost: c.own + best, from };
    });
    table.push(next); prev = next;
  }
  let k = prev.reduce((b, c, i) => (c.cost < prev[b].cost ? i : b), 0);
  const points = [];
  for (let i = columns.length - 1; i >= 0; i--) { const c = table[i][k]; points.unshift({ x: coarse[i].x, y: c.y, edge: c.edge }); k = c.from; }
  return points;
}

// 片側の肩の線。返り値: { points, sure, why } 。線にできない時は points が null
export function findSide(mask, gray, box, vw, vh, opt = SHOULDER) {
  const c = coarseLine(mask, box, vw, vh, opt);
  if (c.points.length < opt.minPoints) return { points: null, sure: false, why: c.covered > c.below ? "肩の上が、髪や服などで隠れています" : "肩が、画面の下か外にあるようです" };
  const fine = refineLine(c.points, gray, box, vw, opt);
  const strong = fine.filter((p) => p.edge >= opt.minEdge).length / fine.length, cover = c.points.length / c.columns;
  const why = strong < opt.minStrong ? "境目がはっきりしません" : cover < opt.minCover ? "一部の列でしか見つかりません" : "";
  // 境目が弱い時は、部品のおおよその線を、そのまま参考にする
  const points = (strong < opt.minStrong ? c.points : fine).map((p) => ({ x: p.x, y: p.y }));
  return { points, sure: !why, why };
}

// 点が、あごから外側へ、顔の幅の何倍の所にあるか
const distance = (side, face) => (p) => (SIDES[side] * (p.x - face.chin.x)) / face.fw;

// 内側から外へ線をたどり、急に下がり始める点より後(腕の部分)を除く。points は内側から外への順
export function cutArm(points, face, opt = SHOULDER) {
  const span = face.fw * opt.armSpanK;
  for (let i = 0, j = 0; i < points.length; i++) {
    while (j < points.length && Math.abs(points[j].x - points[i].x) < span) j++;
    if (j >= points.length) break;
    if ((points[j].y - points[i].y) / Math.abs(points[j].x - points[i].x) > opt.armSlope) return points.slice(0, i + 1);
  }
  return points;
}

// 肩の領域: 見つけた線のうち、横が範囲の中で、腕より内側の部分を、上下に広げた帯。点が少ない時は null
export function bandRegion(side, found, face, opt = SHOULDER) {
  const out = distance(side, face), inRange = (found?.points || []).filter((p) => out(p) >= opt.bandInnerK).sort((a, b) => out(a) - out(b));
  // 腕の始まりは、範囲の外側の端の少し先まで見て決める(端の近くの腕も、除けるように)
  const shoulder = cutArm(inRange, face, opt).filter((p) => out(p) <= opt.bandOuterK).sort((a, b) => a.x - b.x);
  return shoulder.length >= opt.minPoints ? { line: shoulder.map((p) => ({ x: p.x, y: p.y })), half: face.fh * opt.bandHalfK, sure: found.sure } : null;
}

// 固定中に使う帯を決める。固定していなければ空。固定中は、最初の帯を残す(より確かな帯が出た時だけ入れ替える: 肩の点で決めた帯 > 今までの方法の帯、その中で 実線 > 参考)
export function holdBands(fixed, shoulders, locked) {
  if (!locked) return {};
  const next = { ...fixed }, rank = (b) => (b.posed ? 2 : 0) + (b.sure ? 1 : 0);
  for (const side of Object.keys(SIDES)) {
    const now = shoulders?.[side]?.band;
    if (now && (!next[side] || rank(now) > rank(next[side]))) next[side] = now;
  }
  return next;
}

export function bandText(bands, locked) {
  return "肩の領域: " + Object.keys(SIDES).map((side) => { const b = bands?.[side]; return SIDE_NAMES[side] + " " + (!b ? "なし" : (locked ? "固定" : "追従") + (b.sure ? "" : "(参考)")); }).join(" / ");
}

export function shoulderText(shoulders) {
  if (!shoulders) return "肩の線: —";
  return "肩の線: " + Object.keys(SIDES).map((side) => {
    const s = shoulders[side];
    return SIDE_NAMES[side] + " " + (!s?.points ? "なし(" + (s?.why || "探す範囲が画面の外です") + ")" : s.sure ? "実線" : "点線(" + s.why + ")");
  }).join(" / ");
}
