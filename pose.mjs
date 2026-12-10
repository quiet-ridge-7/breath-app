// pose.mjs — 姿勢の部品が返す点を、画面に出す形にする。画面を使わない。肩の点は、肩の線の目安にも使う(shoulder_near.mjs)。
export const POSE_SHOULDER = { right: 12, left: 11 };   // 左右は、本人から見た左右
const HEAD = 11;                                        // 0〜10 は、鼻・目・耳・口
export const POSE_SURE = 0.5;                           // ★ 仮の値。見え具合がこれ以上なら、塗った点

// 画面の中の点だけを返す。肩はいつも、ほか(顔、ひじなど)は見えている時だけ。x, y は映像の画素
export function posePoints(landmarks, W, H) {
  return (landmarks || []).slice(0, 33).flatMap((p, i) => {
    const v = p.visibility ?? 0, side = Object.keys(POSE_SHOULDER).find((k) => POSE_SHOULDER[k] === i) || null, sure = v >= POSE_SURE;
    const inside = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
    return inside && (side || sure) ? [{ i, side, head: i < HEAD, x: p.x * W, y: p.y * H, v, sure }] : [];
  });
}

export function poseText(points) {
  if (!points) return "姿勢の点: —";
  if (!points.length) return "姿勢の点: 体が見つかりません";
  return "姿勢の点: " + [["right", "右肩"], ["left", "左肩"]].map(([side, name]) => { const p = points.find((q) => q.side === side); return name + " " + (p ? "見え具合 " + Math.round(p.v * 100) + "%" : "画面の外"); }).join(" / ");
}
