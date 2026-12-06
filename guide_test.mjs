// guide_test.mjs — 範囲の計算などの試験。  実行: node guide_test.mjs
import { LOCK, newLock, stepLock, boxesShift, AREA, BOXES, neckArea, twoBoxes, inflate, toBox, smoothArea, areaMoved, strengthOf, countPoints, minScoreFromSlider, sliderFromMinScore, guideText, HEAD, headGuide, headHint } from "./guide.mjs";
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
  const a = area({ top: 100, h: 220 }), box = { x: 0, y: 0, w: 50, h: 50 };
  const r = (key, o = {}) => ({ key, area: a, box, counts: { total: 20 }, ...o });
  const g = (o) => guideText({ modelReady: true, hasFace: true, regions: [r("neck"), r("notch")], paused: false, ...o });
  check("G14 案内の文: 準備中、顔なし、停止中、そろった", /準備/.test(g({ modelReady: false })) && /顔が見つかりません/.test(g({ hasFace: false })) && /止めています/.test(g({ paused: true })) && /2つの枠を表示しています/.test(g({})) && /固定しました/.test(g({ locked: true })) && /固定しました/.test(g({ locked: true, hasFace: false })) && /止めています/.test(g({ locked: true, paused: true })));
  check("G15 案内の文は、どの枠の問題かを言う(画面の外、小さすぎる、点が少ない)", /胸骨上窩の枠が画面の外/.test(g({ regions: [r("neck"), r("notch", { area: { ...a, visible: 0.5 } })] })) && /胸骨上窩の枠が小さすぎ/.test(g({ regions: [r("neck"), r("notch", { box: null })] })) && /首の枠の点が少ない/.test(g({ regions: [r("neck", { counts: { total: 3 } }), r("notch")] })) && /首のあたりに、点が 20 個/.test(g({ regions: [r("wide")] })));
}
for (const h of [160, 250, 330]) {
  const w = h * 0.75, top = 30, b = twoBoxes(makeFace({ frame: F, top, h, w }), F.w, F.h), chin = top + h;
  const ok = ["neck", "notch"].every((k) => near(b[k].w, w * BOXES[k].widthK) && near(b[k].h, h * BOXES[k].heightK) && near(b[k].x + b[k].w / 2, 640) && near(b[k].y + b[k].h / 2, chin + h * BOXES[k].downK));
  check(`G16 顔の高さ ${h}: 2つの枠の大きさと位置が、顔に比例する。首はあごのすぐ下、胸骨上窩はその下で、小さい`, ok && Math.abs(b.neck.y - chin) < h * 0.05 && b.neck.y + b.neck.h / 2 < b.notch.y + b.notch.h / 2 && b.notch.w < b.neck.w, JSON.stringify(b));
}
{
  const s = twoBoxes(makeFace({ frame: F, top: 60, h: 220 }), F.w, F.h), t = twoBoxes(makeFace({ frame: F, top: 60, h: 220, roll: 15 }), F.w, F.h);
  const dn = (k) => s[k].x - t[k].x;
  const want = (k) => Math.sin((15 * Math.PI) / 180) * 220 * (1 + BOXES[k].downK);   // 傾きの中心は額なので、あごまでの分(1)も含む
  check("G17 顔が傾くと、下の枠ほど、横に大きくずれる", near(dn("neck"), want("neck"), 1) && near(dn("notch"), want("notch"), 1) && dn("notch") > dn("neck"), dn("neck") + " " + dn("notch"));
  check("G18 顔が分からない時は null", twoBoxes(null, 1280, 720) === null && twoBoxes([], 1280, 720) === null);
  const p = inflate({ x: 100, y: 200, w: 50, h: 40 }, 14, 640, 480), q = inflate({ x: 0, y: 460, w: 50, h: 20 }, 14, 640, 480);
  check("G19 四角を広げる(画面の外には出ない)", p.x === 86 && p.y === 186 && p.w === 78 && p.h === 68 && q.x === 0 && q.y + q.h === 480 && q.w === 64, JSON.stringify([p, q]));
}
{
  // 画面に描かれた枠(目で読み取った画素): 首 x144〜235, y281〜315 / 胸骨上窩 x171〜210, y304〜340。顔の点: 額(190,86) あご(185,285) 左右(110,171)(269,173)
  const W = 420, H = 415, lm = [];
  for (const [i, x, y] of [[10, 190, 86], [152, 185, 285], [234, 110, 171], [454, 269, 173]]) lm[i] = { x: x / W, y: y / H };
  const b = twoBoxes(lm, W, H);
  const close = (a, x0, y0, x1, y1) => near(a.x, x0, 8) && near(a.y, y0, 6) && near(a.x + a.w, x1, 8) && near(a.y + a.h, y1, 6);
  check("G20 描かれた首の枠と胸骨上窩の枠に、近い位置と大きさになる", close(b.neck, 144, 281, 235, 315) && close(b.notch, 171, 304 + 9, 210, 340 + 9), JSON.stringify(b));   // 胸骨上窩は、描かれた位置より、枠の高さの 1/4(約9画素)下
}
{
  const at = (dx = 0, dy = 0, scale = 1) => twoBoxes(makeFace({ frame: F, cx: 640 + dx, top: 60 + dy, h: 220 * scale }), F.w, F.h);
  const base = at(), nw = base.neck.w;
  check("G21 動きの大きさは、首の枠の幅を1として測る", near(boxesShift(base, at(nw * 0.1)), 0.1, 1e-6) && boxesShift(base, base) === 0 && boxesShift(base, at(0, 0, 1.3)) > 0.2);
  const run = (lock, list) => list.reduce((l, [t, a]) => stepLock(l, a, t), lock);
  const steady = (from, to, a) => Array.from({ length: Math.floor((to - from) / 100) + 1 }, (_, i) => [from + i * 100, a]);
  check("G22 0.5秒たつ前は固定しない。0.5秒そろうと固定する", LOCK.holdMs === 500 && !run(newLock(), steady(0, 400, base)).locked && run(newLock(), steady(0, 500, base)).locked);
  check("G23 小さいふるえ(幅の 5%)があっても、固定する", run(newLock(), steady(0, 500, base).map(([t], i) => [t, at(i % 2 ? nw * 0.05 : 0)])).locked);
  check("G24 動き続ける(0.1秒ごとに幅の 5%ずつ)と、固定しない", !run(newLock(), steady(0, 3000, base).map(([t], i) => [t, at(i * nw * 0.05)])).locked);
  const locked = run(newLock(), steady(0, 500, base));
  const small = run(locked, steady(600, 4000, at(nw * 0.2)));
  check("G25 固定中は、少し動いても(幅の 20%)、固定した位置のまま", small.locked && near(small.fixed.neck.x, base.neck.x, 1e-6));
  check("G26 大きく動いても、一瞬(0.2秒)なら解除しない。戻れば、そのまま", run(locked, [[600, at(nw)], [800, at(nw)], [900, base], [1400, at(nw)], [1500, base]]).locked);
  const moved = run(locked, steady(600, 900, at(nw)));
  const again = run(moved, steady(1000, 1500, at(nw)));
  check("G27 大きく 0.3秒 動くと解除。新しい場所で、また0.5秒そろうと固定", !moved.locked && again.locked && near(again.fixed.neck.x, at(nw).neck.x, 1e-6));
  check("G28 顔が見えない時は、1秒より短ければ固定のまま、1秒で解除", run(locked, steady(600, 1500, null)).locked && !run(locked, steady(600, 1600, null)).locked);
  check("G29 固定していない時に顔が消えると、数え直し", !run(newLock(), [...steady(0, 400, base), [450, null], ...steady(500, 900, base)]).locked);
}
// ---- 頭の位置の目安 ----
{
  const hg = headGuide(640, 480), hint = (o) => headHint(makeFace({ frame: { w: 640, h: 480 }, ...o }), 640, 480);
  check("G30 目安の頭: 中心は画面の横の真ん中。あごは、画面の高さの真ん中。高さは 33%。だ円の下の端が、あご", near(hg.cx, 320) && near(hg.chinY, 240) && near(hg.fh, 158.4) && near(hg.cy + hg.ry, 240) && near(hg.cy - hg.ry, 240 - 158.4) && hg.rx < hg.ry, JSON.stringify(hg));
  const ok = hint({ cx: 320, top: 73, h: 160, w: 120 });
  check("G31 目安の頭に、ほぼ合っている顔では、案内なし", ok === null, String(ok));
  check("G32 顔が画面の下に寄っている(あごが、目安より、画面の高さの 12% より下)と、カメラを下へ向ける案内", /下に寄っています.*カメラを少し下へ/.test(hint({ cx: 320, top: 200, h: 160, w: 120 })), String(hint({ cx: 320, top: 200, h: 160, w: 120 })));
  check("G33 12% 以内のずれなら、案内なし(あご 240 + 57.6 = 297.6 まで)", hint({ cx: 320, top: 135, h: 160, w: 120 }) === null && /下に寄って/.test(hint({ cx: 320, top: 140, h: 160, w: 120 })));
  check("G34 顔が大きすぎる(1.3倍をこえる)と「近すぎます」。遠すぎる(0.7倍に満たない)と「遠すぎます」", /近すぎます/.test(hint({ cx: 320, top: 30, h: 215, w: 160 })) && /遠すぎます/.test(hint({ cx: 320, top: 150, h: 100, w: 75 })) && hint({ cx: 320, top: 100, h: 130, w: 98 }) === null, [hint({ cx: 320, top: 30, h: 215, w: 160 }), hint({ cx: 320, top: 150, h: 100, w: 75 })].join(" | "));
  check("G35 顔が横に寄っている(画面の幅の 25% をこえる)と、真ん中に来る案内", /横に寄っています/.test(hint({ cx: 520, top: 73, h: 160, w: 120 })) && hint({ cx: 450, top: 73, h: 160, w: 120 }) === null);
  check("G36 顔の点が無い時は、null。画面の大きさが変わっても、割合は同じ(1280 × 720)", headHint(null, 640, 480) === null && near(headGuide(1280, 720).chinY, 360) && near(headGuide(1280, 720).fh, 237.6));
}

console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
