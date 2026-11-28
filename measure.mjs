// measure.mjs — 呼吸の測定(M1)の、画面を使わない部分。回数の計算は breath.mjs。
export const MEASURE = {      // ★ すべて仮の値
  seconds: 60,
  minPoints: 5,               // 枠の中の点がこれより少ないと、その枠は測らない
  maxPoints: 80, grid: 14, minDist: 5,
  liveAfter: 8,               // この秒数がたってから、途中の波形を出す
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

// 1つの枠の結果を、画面の文にする。entry: { count, result }
export function resultText(entry) {
  if (!entry) return { main: "—", note: "" };
  const note = "使った点 " + entry.count + " 個";
  if (!entry.result) return { main: "測れません", note: "点が少なすぎます(" + MEASURE.minPoints + " 個以上が必要)。" + note };
  if (entry.result.ok) return { main: entry.result.bpm.toFixed(1) + " 回/分", note };
  return { main: "測り直し", note: entry.result.message + "。" + note };
}
