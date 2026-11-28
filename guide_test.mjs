// guide_test.mjs — 範囲の計算などの試験。  実行: node guide_test.mjs
import { AREA, neckArea, toBox, smoothArea, areaMoved, strengthOf, countPoints, minScoreFromSlider, sliderFromMinScore, guideText } from "./guide.mjs";
import { makeFace } from "./test_face.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;
const F = { w: 1280, h: 720 };
const area = (o = {}) => neckArea(makeFace({ frame: F, ...o }), F.w, F.h);

for (const h of [150, 250, 330]) {
  const w = h * 0.75, a = area({ top: 40, h, w });
  check(`G1 顔の高さ ${h}: 範囲の幅・高さ・位置が、顔に比例する`, near(a.w, w * AREA.widthK) && near(a.h, h * AREA.heightK) && near(a.x + a.w / 2, 640) && near(a.y, 40 + h + h * AREA.gapK), JSON.stringify(a));
}
{
  const a = area({ cx: 300, top: 50, h: 200 });
  check("G2 顔が左に寄ると、範囲も左へ", near(a.x + a.w / 2, 300), JSON.stringify(a));
  const t = area({ top: 80, h: 200, roll: 15 }), u = area({ top: 80, h: 200, roll: -15 }), s = area({ top: 80, h: 200 });
  check("G3 顔が傾くと、あごの先の方向へ、範囲がずれる(左右対称)。大きさは変わらない", t.x < s.x - 40 && u.x > s.x + 40 && near((t.x + u.x) / 2, s.x) && near(t.w, s.w) && near(t.h, s.h), JSON.stringify([t.x, s.x, u.x]));
  check("G4 範囲の上の端は、あごより下", s.y >= 80 + 200, String(s.y));
}
{
  const a = area({ top: 100, h: 220 }), b = area({ top: 330, h: 220 });
  check("G5 画面の中に入る割合: 全部入る = 1、下がはみ出すと小さくなる", near(a.visible, 1, 1e-6) && b.visible < 0.7 && b.visible > 0, a.visible + " " + b.visible);
  const box = toBox(b, F.w, F.h);
  check("G6 四角は、画面の中の整数にする", box && Number.isInteger(box.x) && box.y + box.h <= F.h && box.x >= 0, JSON.stringify(box));
  check("G7 ほとんど画面の外なら、四角は作らない", toBox(area({ top: 520, h: 200 }), F.w, F.h) === null);
}
check("G8 顔の点が無い・足りない・小さすぎる時は、範囲なし", neckArea(null, 1280, 720) === null && neckArea([], 1280, 720) === null && area({ h: 10 }) === null);
{
  const p = area({ top: 100, h: 200 }), n = area({ top: 110, h: 200 }), far = area({ cx: 900, top: 100, h: 200 });
  const m = smoothArea(p, n, 0.5);
  check("G9 小さい動きは、なめらかに追う。大きく飛んだ時は、すぐ移る", near(m.y, p.y + 5) && smoothArea(p, far).x === far.x && smoothArea(p, null) === null);
  check("G10 選び直し: 小さい動きでは false、中心のずれや大きさの変化が大きいと true", !areaMoved(p, n) && areaMoved(p, far) && areaMoved(p, area({ top: 100, h: 260 })));
}
check("G11 強さの区切り", strengthOf(10) === "strong" && strengthOf(2) === "mid" && strengthOf(0.3) === "weak");
{
  const c = countPoints([{ ok: true, score: 9 }, { ok: true, score: 2 }, { ok: true, score: 1 }, { ok: false, score: 9 }]);
  check("G12 点の数え方(見失いは、別に数える)", c.total === 4 && c.strong === 1 && c.mid === 1 && c.weak === 1 && c.lost === 1, JSON.stringify(c));
}
check("G13 つまみ: 左端 = 5、右端 = 0.1、右ほど下がる。逆の計算も合う", near(minScoreFromSlider(0), 5, 1e-9) && near(minScoreFromSlider(100), 0.1, 1e-9) && minScoreFromSlider(60) < minScoreFromSlider(40) && near(minScoreFromSlider(sliderFromMinScore(0.6)), 0.6, 0.02));
{
  const a = area({ top: 100, h: 220 }), many = { total: 50 };
  const g = (o) => guideText({ modelReady: true, hasFace: true, area: a, counts: many, paused: false, ...o });
  check("G14 案内の文: 準備中、顔なし、画面の外、点が少ない、そろった、停止中", /準備/.test(g({ modelReady: false })) && /顔が見つかりません/.test(g({ hasFace: false })) && /画面の外/.test(g({ area: { ...a, visible: 0.5 } })) && /少ない/.test(g({ counts: { total: 3 } })) && /50 個/.test(g({})) && /止めています/.test(g({ paused: true })));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
