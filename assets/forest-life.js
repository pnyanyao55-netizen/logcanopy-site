// 図鑑の生き物・植物と川の描画（暫定の絵。詳細デザインは後で差し替える）
//
// forest-render.js の drawCloseup から呼ばれる。見た目のデータは defs/appearance.json
// （simulate.py が forest.js の life.appearance に入れる）。
// 何をどこに描くかは、その日の図鑑の状態（住んでいる・今日見かけた・茂っている）と川の状態だけで決まる。
// 位置は種の ID から決まるので、同じ日なら毎回同じ場所に描かれる。
(function () {
"use strict";
const R = window.ForestRender, P = R.parts;
let c = null;
let MONTH = 6;       // 描いている日の月（0〜11）。季節で色が変わる絵（蔦の紅葉など）が使う

// ---------- 小道具 ----------
const rnd = (seed) => P.rng(P.hashStr(seed));
const SCALE = 1.7;   // appearance.json の size に掛ける倍率（寄りの構図の木の大きさに合わせる）
function ell(x, y, rx, ry, rot = 0) { c.beginPath(); c.ellipse(x, y, Math.max(0.3, rx), Math.max(0.3, ry), rot, 0, Math.PI * 2); c.fill(); }
function circ(x, y, r) { ell(x, y, r, r); }
function poly(pts) { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let k = 2; k < pts.length; k += 2) c.lineTo(pts[k], pts[k + 1]); c.closePath(); c.fill(); }
function line(pts, w, col) {
  c.strokeStyle = col; c.lineWidth = Math.max(0.6, w); c.lineCap = "round"; c.lineJoin = "round";
  c.beginPath(); c.moveTo(pts[0], pts[1]); for (let k = 2; k < pts.length; k += 2) c.lineTo(pts[k], pts[k + 1]); c.stroke();
}
let NO_GLOW = false;   // ドット絵で描くときは光を描かない（forest-pixel.js がディザの光を描く）
function glow(x, y, r, col) {
  if (NO_GLOW) return;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
}

function appearance(F, id) {
  const A = F.life && F.life.appearance;
  if (!A) return null;
  F._ap = F._ap || {};
  if (!F._ap[id]) {
    const sp = F.life.species[id];
    F._ap[id] = Object.assign({ shape: "beetle", place: "ground", size: 8, count: 1, colors: ["#666666"] },
                              A.categories[sp.category] || {}, A.species[id] || {});
  }
  return F._ap[id];
}
function inSeason(sp, month) {
  return sp.seasons.includes("通年") || sp.seasons.includes(R.SEASON_JA[month]);
}

// ---------- 川 ----------
const RIVER_W = [0, 0.05, 0.085, 0.12];
const WATER_K = { "-1": 0.55, "0": 1, "1": 1.25, "2": 1.55 };
function riverGeom(F, i, groundY, H) {
  const env = F.life && F.life.daily[i] && F.life.daily[i].env;
  if (!env || !env.river_stage) return null;
  const wl = env.water_level ?? 0;
  const top = groundY + H * 0.045;
  const width = H * RIVER_W[env.river_stage] * (WATER_K[String(wl)] ?? 1);
  return { top, bottom: Math.min(H - 3, top + width), stage: env.river_stage, wl, stab: env.stability ?? 2 };
}
function drawRiver(ctx, geo) {
  const rv = geo.river;
  if (!rv) return;
  c = ctx;
  const { W, U, pan } = geo;
  let deep = "#3f7fa8", shallow = "#6aafd2";
  if (rv.wl >= 1) { // 青と茶の中間は灰色になるので、増水では茶にはっきり寄せる
    const m = rv.wl === 1 ? 0.35 : 0.75; deep = P.mixHex(deep, "#7a5a2e", m); shallow = P.mixHex(shallow, "#c09a5c", m); }
  if (rv.wl < 0) { shallow = P.mixHex(shallow, "#b8d8e0", 0.4); }
  const snow = P.snowAmount(geo.doy);
  if (snow > 0.5) { deep = P.mixHex(deep, "#cfe3ee", 0.25); shallow = P.mixHex(shallow, "#e4f0f5", 0.3); }
  const edge = (x, y0, amp) => y0 + Math.sin((x + pan) / (37 * U)) * amp * U + Math.sin((x + pan) / (13 * U)) * 0.6 * U;
  // 岸の影
  c.fillStyle = "rgba(60,50,30,.25)";
  c.beginPath(); c.moveTo(0, edge(0, rv.top - 2 * U, 1.5));
  for (let x = 0; x <= W; x += 6) c.lineTo(x, edge(x, rv.top - 2 * U, 1.5));
  for (let x = W; x >= 0; x -= 6) c.lineTo(x, edge(x, rv.bottom + 2 * U, 1.2));
  c.closePath(); c.fill();
  // 水
  const g = c.createLinearGradient(0, rv.top, 0, rv.bottom);
  g.addColorStop(0, shallow); g.addColorStop(1, deep);
  c.fillStyle = g;
  c.beginPath(); c.moveTo(0, edge(0, rv.top, 1.5));
  for (let x = 0; x <= W; x += 6) c.lineTo(x, edge(x, rv.top, 1.5));
  for (let x = W; x >= 0; x -= 6) c.lineTo(x, edge(x, rv.bottom, 1.2));
  c.closePath(); c.fill();
  // 渇水: 石が顔を出す
  if (rv.wl < 0) {
    c.fillStyle = "#a59c8c";
    for (let k = 0; k < 40; k++) {
      const r = rnd("stone" + k), x = ((r() * geo.worldW * 1.1 - pan) % (W + 40) + W + 40) % (W + 40) - 20;
      ell(x, rv.top + (rv.bottom - rv.top) * (0.3 + r() * 0.5), (2 + r() * 3) * U, (1.2 + r()) * U);
    }
  }
  // さざ波: 安定しているほど少なく、穏やか。水が多いほど速く流れる（右へ）
  const n = Math.round((4 - rv.stab) * 7 * W / 400);
  const t = geo.t || 0, flow = (9 + 6 * rv.wl) * U * (geo.t === undefined ? 0 : 1);
  c.lineWidth = 1 * U; c.lineCap = "round";
  for (let k = 0; k < n; k++) {
    const r = rnd("ripple" + k), span = W + 60;
    const depth = r(), sp = flow * (0.7 + depth * 0.6);          // 流れの中ほどが速い
    const x = ((r() * span * 3 - pan + t * sp) % span + span) % span - 30;
    const y = rv.top + (rv.bottom - rv.top) * (0.15 + depth * 0.7), len = (4 + r() * 8) * U * (1 + (3 - rv.stab) * 0.25);
    const a = geo.t === undefined ? 0.55 : 0.3 + 0.3 * (0.5 + 0.5 * Math.sin(t * (1 + r()) + k));   // きらめき
    c.strokeStyle = `rgba(255,255,255,${a.toFixed(2)})`;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + len / 2, y - 1.2 * U, x + len, y); c.stroke();
  }
}

// ---------- 形 ----------
const WING = "rgba(225,238,246,.7)", WING_EDGE = "rgba(110,130,140,.45)";   // すき通ったはね
// どれも (0,0) が足元（魚は体の中心）、右向き。s は大きさ(px)。
// 飛んでいる小鳥（横から）。wing: 0 翼が上・1 水平・2 下。足元（止まっていた所）を (0,0) として、体はその少し上
function flyBird(s, b, belly, head, ap, wing) {
  c.fillStyle = b;
  poly([-s * 0.28, -s * 0.5, -s * 0.72 * (ap.tail || 1), -s * 0.52, -s * 0.66 * (ap.tail || 1), -s * 0.4, -s * 0.28, -s * 0.4]);   // 尾
  if (wing === 2) { poly([-s * 0.16, -s * 0.46, s * 0.12, -s * 0.48, -s * 0.02, -s * 0.05, -s * 0.3, -s * 0.1]); }   // 向こう側の翼（下）
  else { c.globalAlpha = 0.8; poly([-s * 0.1, -s * 0.5, s * 0.1, -s * 0.52, -s * 0.06, -s * (wing === 0 ? 1.0 : 0.62), -s * 0.3, -s * (wing === 0 ? 0.92 : 0.6)]); c.globalAlpha = 1; }
  ell(0, -s * 0.45, s * 0.36, s * 0.17, -0.08);                                       // 体
  c.fillStyle = belly; ell(s * 0.06, -s * 0.38, s * 0.22, s * 0.09, -0.08);
  c.fillStyle = head; circ(s * 0.32, -s * 0.56, s * 0.17);
  c.fillStyle = "#3a3028"; poly([s * 0.46, -s * 0.6, s * (0.46 + 0.15 * (ap.beak || 1)), -s * 0.56, s * 0.46, -s * 0.52]);
  if (ap.eyering) { c.fillStyle = "#ffffff"; circ(s * 0.37, -s * 0.59, s * 0.06); }
  c.fillStyle = "#111"; circ(s * 0.37, -s * 0.59, s * 0.032);
  c.fillStyle = b;                                                                     // 手前の翼
  if (wing === 0) poly([-s * 0.14, -s * 0.5, s * 0.14, -s * 0.54, s * 0.0, -s * 1.12, -s * 0.34, -s * 1.02]);
  else if (wing === 1) poly([-s * 0.2, -s * 0.47, s * 0.16, -s * 0.5, s * 0.02, -s * 0.6, -s * 0.48, -s * 0.58]);
  else poly([-s * 0.14, -s * 0.44, s * 0.14, -s * 0.46, s * 0.02, s * 0.02, -s * 0.3, -s * 0.04]);
  c.globalAlpha = 0.22; c.fillStyle = "#000";                                          // 翼に少し影（体と分かれて見えるように）
  if (wing === 0) poly([-s * 0.1, -s * 0.6, s * 0.06, -s * 0.62, s * 0.0, -s * 1.12, -s * 0.34, -s * 1.02]);
  else if (wing === 1) poly([-s * 0.2, -s * 0.52, s * 0.0, -s * 0.54, -s * 0.48, -s * 0.58]);
  else poly([-s * 0.1, -s * 0.3, s * 0.1, -s * 0.32, s * 0.02, s * 0.02, -s * 0.3, -s * 0.04]);
  c.globalAlpha = 1;
}
const SHAPES = {
  fish(s, ap) {
    const [b, belly, acc] = ap.colors;
    const L = s, h = s * (ap.bighead ? 0.28 : 0.22);
    c.globalAlpha = 0.88;
    c.fillStyle = b; poly([-L / 2, 0, -L / 2 - L * 0.22, -h * 0.9, -L / 2 - L * 0.22, h * 0.9]);
    ell(0, 0, L / 2, h);
    c.fillStyle = belly; ell(L * 0.02, h * 0.4, L * 0.4, h * 0.5);
    if (ap.bighead) { c.fillStyle = b; circ(L * 0.28, 0, h * 1.1); }
    if (ap.stripe && acc) { c.fillStyle = acc; ell(0, h * 0.05, L * 0.34, h * 0.18); }
    if (ap.spots && acc) { c.fillStyle = acc; for (let k = 0; k < 4; k++) ell(-L * 0.25 + k * L * 0.15, -h * 0.1, L * 0.035, h * 0.3); }
    if (ap.whiskers) line([L * 0.48, h * 0.1, L * 0.62, h * 0.6], s * 0.03, b), line([L * 0.48, h * 0.1, L * 0.65, h * 0.1], s * 0.03, b);
    c.fillStyle = "#1a1a1a"; circ(L * 0.33, -h * 0.25, Math.max(0.6, s * 0.035));
    c.globalAlpha = 1;
  },
  eel(s, ap) {
    const [b, belly] = ap.colors;
    c.globalAlpha = 0.88;
    const pts = [];
    for (let k = 0; k <= 10; k++) pts.push(-s / 2 + k * s / 10, Math.sin(k * 0.9) * s * 0.06);
    line(pts, s * 0.1, b);
    line(pts.map((v, k) => (k % 2 ? v + s * 0.025 : v)), s * 0.04, belly);
    c.fillStyle = "#1a1a1a"; circ(s * 0.45, -s * 0.02, Math.max(0.6, s * 0.02));
    c.globalAlpha = 1;
  },
  bird(s, ap, wing) {
    if (wing !== undefined && wing !== null) return flyBird(s, ap.colors[0], ap.colors[1], ap.colors[2] || ap.colors[0], ap, wing);
    const [b, belly, head] = ap.colors;
    c.fillStyle = b; poly([-s * 0.3, -s * 0.48, -s * 0.75 * (ap.tail || 1), -s * 0.28, -s * 0.28, -s * 0.36]);
    ell(0, -s * 0.45, s * 0.42, s * 0.3);
    c.fillStyle = belly; ell(s * 0.1, -s * 0.36, s * 0.26, s * 0.2);
    c.fillStyle = head || b; circ(s * 0.3, -s * 0.76, s * 0.21);
    c.fillStyle = "#3a3028"; poly([s * 0.48, -s * 0.8, s * (0.48 + 0.16 * (ap.beak || 1)), -s * 0.76, s * 0.48, -s * 0.72]);
    if (ap.eyering) { c.fillStyle = "#ffffff"; circ(s * 0.36, -s * 0.8, s * 0.07); }
    c.fillStyle = "#111"; circ(s * 0.36, -s * 0.8, s * 0.035);
    line([s * 0.02, -s * 0.18, 0, 0], s * 0.05, "#5a4a3a");
  },
  heron(s, ap) {
    const [b, belly, acc] = ap.colors;
    line([-s * 0.04, -s * 0.5, -s * 0.06, 0], s * 0.03, "#6a6a5a"); line([s * 0.06, -s * 0.5, s * 0.08, 0], s * 0.03, "#6a6a5a");
    c.fillStyle = b; ell(0, -s * 0.6, s * 0.26, s * 0.13, -0.15);
    line([s * 0.18, -s * 0.66, s * 0.26, -s * 0.8, s * 0.2, -s * 0.9, s * 0.28, -s * 0.98], s * 0.05, belly);
    c.fillStyle = belly; circ(s * 0.29, -s * 0.98, s * 0.05);
    line([s * 0.32, -s * 0.98, s * 0.45, -s * 0.95], s * 0.025, "#d8b84a");
    line([s * 0.27, -s * 1.0, s * 0.18, -s * 1.02], s * 0.015, acc);
  },
  owl(s, ap) {
    const [b, face, acc] = ap.colors;
    c.fillStyle = b; ell(0, -s * 0.48, s * 0.3, s * 0.45);
    poly([-s * 0.22, -s * 0.85, -s * 0.15, -s * 1.02, -s * 0.06, -s * 0.85]); poly([s * 0.22, -s * 0.85, s * 0.15, -s * 1.02, s * 0.06, -s * 0.85]);
    c.fillStyle = face; ell(0, -s * 0.7, s * 0.22, s * 0.17);
    c.fillStyle = acc; for (let k = 0; k < 3; k++) ell(0, -s * (0.25 + k * 0.1), s * 0.18, s * 0.02);
    c.fillStyle = "#1a1a1a"; circ(-s * 0.09, -s * 0.72, s * 0.045); circ(s * 0.09, -s * 0.72, s * 0.045);
  },
  woodpecker(s, ap, wing) {
    const [b, belly, cap] = ap.colors;
    if (wing !== undefined && wing !== null) {
      flyBird(s, b, belly, b, ap, wing);
      c.fillStyle = cap; ell(s * 0.32, -s * 0.7, s * 0.11, s * 0.05);
      return;
    }
    c.fillStyle = b; ell(0, -s * 0.45, s * 0.2, s * 0.42); poly([-s * 0.05, -s * 0.1, -s * 0.12, s * 0.12, s * 0.05, -s * 0.05]);
    c.fillStyle = belly; ell(s * 0.08, -s * 0.45, s * 0.1, s * 0.3);
    c.fillStyle = b; circ(s * 0.08, -s * 0.86, s * 0.17);
    c.fillStyle = cap; ell(s * 0.06, -s * 0.97, s * 0.12, s * 0.06);
    c.fillStyle = "#3a3028"; poly([s * 0.22, -s * 0.88, s * 0.42, -s * 0.86, s * 0.22, -s * 0.82]);
  },
  pheasant(s, ap) {
    const [b, belly, tail] = ap.colors;
    line([-s * 0.2, -s * 0.38, -s * 0.95, -s * 0.48], s * 0.06, tail);
    line([0, -s * 0.18, 0, 0], s * 0.04, "#6a5a3a");
    c.fillStyle = b; ell(0, -s * 0.32, s * 0.28, s * 0.17);
    c.fillStyle = belly; ell(s * 0.08, -s * 0.27, s * 0.16, s * 0.1);
    c.fillStyle = b; circ(s * 0.26, -s * 0.5, s * 0.09);
    c.fillStyle = "#c8392e"; circ(s * 0.28, -s * 0.5, s * 0.045);
  },
  duck(s, ap) {                                             // カモ・カイツブリ: 水面に浮かぶ（足元＝水面）
    const [b, side, head] = ap.colors;
    c.fillStyle = b; ell(-s * 0.02, -s * 0.14, s * 0.42, s * 0.17); poly([-s * 0.38, -s * 0.2, -s * 0.56, -s * 0.3, -s * 0.36, -s * 0.08]);
    c.fillStyle = side; ell(s * 0.02, -s * 0.1, s * 0.3, s * 0.1);
    c.fillStyle = head || b; ell(s * 0.3, -s * 0.36, s * 0.13, s * 0.12); c.fillRect(s * 0.24, -s * 0.34, s * 0.1, s * 0.2);
    c.fillStyle = "#d8b040"; poly([s * 0.41, -s * 0.38, s * 0.58, -s * 0.33, s * 0.41, -s * 0.3]);
    c.fillStyle = "#111"; circ(s * 0.34, -s * 0.4, s * 0.025);
    c.strokeStyle = "rgba(255,255,255,.45)"; c.lineWidth = Math.max(0.6, s * 0.03);   // 水面の輪
    c.beginPath(); c.ellipse(0, 0, s * 0.55, s * 0.06, 0, 0, Math.PI * 2); c.stroke();
  },
  raptor(s, ap, wing) {                                     // トビ・タカ: 翼を広げて滑空する（足元＝体の中心）。wing: 0 上・1 水平・2 下
    const [b, belly, tip] = ap.colors;
    const k = [3, 1, -1.6][wing ?? 1], wy = (y) => y * k;    // 翼の先ほど上下する
    c.fillStyle = b;
    poly([-s * 0.05, -s * 0.05, -s * 0.55, wy(-s * 0.12) - s * 0.02, -s * 0.62, wy(-s * 0.02) - s * 0.06, -s * 0.12, s * 0.06]);
    poly([s * 0.05, -s * 0.05, s * 0.55, wy(-s * 0.12) - s * 0.02, s * 0.62, wy(-s * 0.02) - s * 0.06, s * 0.12, s * 0.06]);
    poly([-s * 0.07, s * 0.05, -s * 0.12, s * 0.32, s * 0.12, s * 0.32, s * 0.07, s * 0.05]);   // 尾
    c.fillStyle = belly; ell(0, 0, s * 0.08, s * 0.14);
    c.fillStyle = tip || b;
    poly([-s * 0.62, wy(-s * 0.02) - s * 0.06, -s * 0.5, wy(-s * 0.11) - s * 0.02, -s * 0.48, wy(-s * 0.03) - s * 0.02]);
    poly([s * 0.62, wy(-s * 0.02) - s * 0.06, s * 0.5, wy(-s * 0.11) - s * 0.02, s * 0.48, wy(-s * 0.03) - s * 0.02]);
    c.fillStyle = b; circ(0, -s * 0.14, s * 0.06);
  },
  swallow(s, ap, wing) {                                    // wing: 0 上・1 水平・2 下（なければ図鑑の形）
    const [b, belly, throat] = ap.colors;
    c.fillStyle = b;
    if (wing === undefined || wing === null) { poly([0, 0, -s * 0.55, -s * 0.35, -s * 0.2, -s * 0.02]); poly([0, 0, -s * 0.5, s * 0.3, -s * 0.18, s * 0.04]); }
    else {
      const ty = [-0.5, -0.06, 0.38][wing] * s;
      c.globalAlpha = 0.75; poly([s * 0.02, -s * 0.02, -s * 0.38, ty * 0.7 - s * 0.04, -s * 0.12, -s * 0.02]); c.globalAlpha = 1;   // 向こう側の翼
      poly([s * 0.05, 0, -s * 0.5, ty, -s * 0.15, s * 0.02]);
    }
    poly([-s * 0.25, 0, -s * 0.55, -s * 0.08, -s * 0.38, 0, -s * 0.55, s * 0.08]);
    ell(0, 0, s * 0.25, s * 0.08);
    c.fillStyle = belly; ell(0, s * 0.03, s * 0.15, s * 0.04);
    c.fillStyle = throat; circ(s * 0.2, 0.01 * s, s * 0.04);
  },
  quad(s, ap) {
    const [b, sub] = ap.colors;
    const leg = s * 0.26 * (ap.legs || 1), by = -leg - s * 0.17;
    c.fillStyle = P.mixHex(b, "#000000", 0.15);
    for (const lx of [-0.32, -0.22, 0.25, 0.35]) c.fillRect(lx * s - s * 0.03, by, s * 0.06, -by);
    c.fillStyle = b;
    if (ap.bushy) ell(-s * 0.5, by - s * 0.02, s * 0.2, s * 0.08, 0.5);
    else poly([-s * 0.42, by - s * 0.05, -s * 0.52, by + s * 0.08, -s * 0.4, by + s * 0.04]);
    ell(0, by, s * 0.45, s * 0.19);
    if (!ap.mask && !ap.chest && sub) { c.fillStyle = sub; ell(0, by + s * 0.1, s * 0.3, s * 0.07); c.fillStyle = b; }
    if (ap.chest) { c.fillStyle = sub; ell(s * 0.36, by + s * 0.02, s * 0.06, s * 0.08); c.fillStyle = b; }
    const hx = s * 0.47, hy = by - s * 0.12 - (ap.legs > 1.3 ? s * 0.12 : 0);
    if (ap.legs > 1.3) line([s * 0.35, by - s * 0.05, hx, hy], s * 0.1, b);
    circ(hx, hy, s * 0.13);
    ell(hx + s * 0.13, hy + s * 0.03, s * (ap.snout ? 0.12 : 0.08), s * 0.06);
    const ek = ap.ears || 1;
    poly([hx - s * 0.08, hy - s * 0.08, hx - s * 0.05, hy - s * (0.08 + 0.12 * ek), hx, hy - s * 0.1]);
    if (ap.mask) { c.fillStyle = sub; ell(hx + s * 0.04, hy + s * 0.01, s * 0.1, s * 0.05); }
    if (ap.bushy && sub && !ap.mask) { c.fillStyle = sub; circ(-s * 0.66, by - s * 0.1, s * 0.05); }
    if (ap.antlers) {
      const ax = hx - s * 0.03, ay = hy - s * 0.1;
      line([ax, ay, ax - s * 0.06, ay - s * 0.25, ax - s * 0.15, ay - s * 0.35], s * 0.025, "#8a7050");
      line([ax - s * 0.05, ay - s * 0.15, ax + s * 0.04, ay - s * 0.27], s * 0.025, "#8a7050");
    }
    if (ap.horns) line([hx - s * 0.02, hy - s * 0.1, hx - s * 0.06, hy - s * 0.2], s * 0.025, "#2a2420");
    c.fillStyle = "#111"; circ(hx + s * 0.05, hy - s * 0.03, Math.max(0.6, s * 0.02));
  },
  squirrel(s, ap) {
    const [b, belly] = ap.colors;
    c.fillStyle = b; ell(-s * 0.18, -s * 0.55, s * 0.16, s * 0.34, -0.3);
    ell(0, -s * 0.38, s * 0.15, s * 0.26);
    c.fillStyle = belly; ell(s * 0.06, -s * 0.36, s * 0.07, s * 0.17);
    c.fillStyle = b; circ(s * 0.04, -s * 0.7, s * 0.12);
    poly([s * 0.0, -s * 0.78, s * 0.03, -s * 0.92, s * 0.08, -s * 0.8]);
    c.fillStyle = "#111"; circ(s * 0.09, -s * 0.71, s * 0.025);
  },
  rabbit(s, ap) {
    const [b, tail] = ap.colors;
    c.fillStyle = b; ell(0, -s * 0.28, s * 0.32, s * 0.24);
    circ(s * 0.27, -s * 0.5, s * 0.15);
    ell(s * 0.2, -s * 0.78, s * 0.05, s * 0.2, -0.2); ell(s * 0.28, -s * 0.78, s * 0.05, s * 0.2, 0.1);
    c.fillStyle = tail; circ(-s * 0.32, -s * 0.32, s * 0.07);
    c.fillStyle = "#111"; circ(s * 0.33, -s * 0.52, s * 0.025);
  },
  bat(s, ap, wing) {                                        // wing: 0 上・1 水平・2 下
    c.fillStyle = ap.colors[0];
    const k = [1.8, 1, -0.9][wing ?? 1];
    poly([0, 0, -s * 0.5, -s * 0.25 * k, -s * 0.42, -s * 0.05 * k, -s * 0.32, -s * 0.12 * k, -s * 0.22, 0.02 * s,
          s * 0.22, 0.02 * s, s * 0.32, -s * 0.12 * k, s * 0.42, -s * 0.05 * k, s * 0.5, -s * 0.25 * k]);
    ell(0, 0, s * 0.08, s * 0.12);
  },
  glider(s, ap) {
    const [b, belly] = ap.colors;
    c.fillStyle = b; poly([-s * 0.35, -s * 0.2, s * 0.35, -s * 0.25, s * 0.3, -s * 0.75, -s * 0.3, -s * 0.7]);
    c.fillStyle = belly; ell(0, -s * 0.48, s * 0.12, s * 0.2);
    c.fillStyle = b; circ(0, -s * 0.8, s * 0.12); line([0, -s * 0.2, -s * 0.05, s * 0.15], s * 0.08, b);
  },
  mouse(s, ap) {
    const [b, belly] = ap.colors;
    line([-s * 0.3, -s * 0.15, -s * 0.75, -s * 0.05], s * 0.05, b);
    c.fillStyle = b; ell(0, -s * 0.2, s * 0.32, s * 0.18);
    c.fillStyle = belly; ell(s * 0.05, -s * 0.1, s * 0.2, s * 0.07);
    c.fillStyle = b; ell(s * 0.32, -s * 0.22, s * 0.14, s * 0.1);
  },
  frog(s, ap) {
    const [b, belly] = ap.colors;
    c.fillStyle = P.mixHex(b, "#000000", 0.15); ell(-s * 0.3, -s * 0.12, s * 0.22, s * 0.12);
    c.fillStyle = b; ell(0, -s * 0.32, s * 0.48, s * 0.3);
    circ(s * 0.18, -s * 0.6, s * 0.12); circ(s * 0.36, -s * 0.55, s * 0.12);
    c.fillStyle = belly; ell(s * 0.12, -s * 0.18, s * 0.28, s * 0.12);
    c.fillStyle = "#111"; circ(s * 0.2, -s * 0.62, s * 0.05); circ(s * 0.38, -s * 0.57, s * 0.05);
  },
  toad(s, ap) {
    SHAPES.frog(s, ap);
    c.fillStyle = P.mixHex(ap.colors[0], "#000000", 0.25);
    const r = rnd("toad");
    for (let k = 0; k < 8; k++) circ((r() - 0.5) * s * 0.7, -s * (0.2 + r() * 0.3), s * 0.04);
  },
  lizard(s, ap) {
    const [b, sub] = ap.colors;
    const tail = s * 0.7 * (ap.tail || 1);
    line([-s * 0.3, -s * 0.1, -s * 0.3 - tail * 0.5, -s * 0.06, -s * 0.3 - tail, -s * 0.1], s * 0.07, sub && ap.colors.length > 1 && !ap.tail ? sub : b);
    c.fillStyle = b; ell(0, -s * 0.1, s * 0.34, s * 0.09);
    ell(s * 0.38, -s * 0.12, s * 0.12, s * 0.07);
    line([-s * 0.18, -s * 0.06, -s * 0.24, 0], s * 0.04, b); line([s * 0.18, -s * 0.06, s * 0.24, 0], s * 0.04, b);
    if (sub && ap.tail) { c.fillStyle = sub; ell(0, -s * 0.06, s * 0.28, s * 0.03); }
  },
  snake(s, ap) {
    const [b, sub] = ap.colors;
    const pts = [];
    for (let k = 0; k <= 12; k++) pts.push(-s / 2 + k * s / 12, -s * 0.04 - Math.sin(k * 0.8) * s * 0.07);
    line(pts, s * 0.07, b);
    if (sub) line(pts.slice(8, 16), s * 0.07, sub);
    c.fillStyle = b; ell(s * 0.52, pts[pts.length - 1], s * 0.06, s * 0.045);
  },
  butterfly(s, ap) {
    const [w, edge] = ap.colors;
    c.fillStyle = w; c.strokeStyle = edge; c.lineWidth = Math.max(0.5, s * 0.05);
    for (const [x, y, rx, ry, rot] of [[-s * 0.18, -s * 0.2, s * 0.25, s * 0.18, -0.6], [s * 0.18, -s * 0.2, s * 0.25, s * 0.18, 0.6],
                                       [-s * 0.12, s * 0.08, s * 0.15, s * 0.12, 0.4], [s * 0.12, s * 0.08, s * 0.15, s * 0.12, -0.4]]) {
      c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    line([0, -s * 0.25, 0, s * 0.2], s * 0.06, edge);
  },
  dragonfly(s, ap) {
    const [b, eye] = ap.colors, th = ap.thin ? 0.6 : 1;      // thin: イトトンボ・カワトンボ
    c.fillStyle = WING; c.strokeStyle = WING_EDGE; c.lineWidth = Math.max(0.4, s * 0.012);
    for (const [x, r] of [[-s * 0.02, 0.2], [s * 0.06, -0.2]]) {
      c.beginPath(); c.ellipse(x, -s * 0.12, s * 0.06 * th, s * 0.24, r, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    line([-s * 0.5, 0, s * 0.35, 0], s * 0.07 * th, b);
    c.fillStyle = eye; circ(s * 0.4, 0, s * 0.06 * (ap.thin ? 0.8 : 1));
  },
  moth(s, ap) {                                             // ガ: 三角に開いたはね、太い胴
    const [w, edge] = ap.colors;
    c.fillStyle = w;
    poly([0, -s * 0.15, -s * 0.55, -s * 0.05, -s * 0.42, s * 0.22, 0, s * 0.08]);
    poly([0, -s * 0.15, s * 0.55, -s * 0.05, s * 0.42, s * 0.22, 0, s * 0.08]);
    c.fillStyle = edge || w;
    circ(-s * 0.3, s * 0.03, s * 0.07); circ(s * 0.3, s * 0.03, s * 0.07);
    line([0, -s * 0.2, 0, s * 0.2], s * 0.12, P.mixHex(w, "#000000", 0.35));
    line([0, -s * 0.2, -s * 0.12, -s * 0.36], s * 0.03, edge || w); line([0, -s * 0.2, s * 0.12, -s * 0.36], s * 0.03, edge || w);
  },
  grasshopper(s, ap) {                                      // バッタ・キリギリス
    const [b, sub] = ap.colors, L = ap.long ? 1.25 : 1;
    c.fillStyle = b; ell(0, -s * 0.2, s * 0.42 * L, s * 0.12);
    c.fillStyle = sub || b; ell(-s * 0.05, -s * 0.24, s * 0.32 * L, s * 0.06);
    c.fillStyle = b; ell(s * 0.42 * L, -s * 0.24, s * 0.1, s * 0.09);
    line([-s * 0.05, -s * 0.2, -s * 0.3, -s * 0.48, -s * 0.48, -s * 0.02], s * 0.06, b);
    line([s * 0.2, -s * 0.15, s * 0.18, 0], s * 0.03, b);
    line([s * 0.48 * L, -s * 0.3, s * 0.85 * L, -s * 0.55], s * 0.02, b);
  },
  caterpillar(s, ap) {                                      // イモムシ・ミノムシ
    const [b, sub] = ap.colors;
    for (let k = 0; k < 6; k++) { c.fillStyle = k % 2 ? (sub || b) : b; circ(-s * 0.4 + k * s * 0.16, -s * 0.12 - Math.sin(k * 0.9) * s * 0.05, s * 0.12); }
  },
  strider(s, ap) {                                          // アメンボ: 水面に足を広げる
    const b = ap.colors[0];
    line([-s * 0.35, 0, s * 0.3, 0], s * 0.08, b);
    for (const [x0, x1, y1] of [[s * 0.15, s * 0.5, -s * 0.2], [s * 0.15, s * 0.5, s * 0.2], [-s * 0.05, -s * 0.6, -s * 0.3], [-s * 0.05, -s * 0.6, s * 0.3]])
      line([x0, 0, x1, y1], s * 0.025, b);
    c.fillStyle = "rgba(255,255,255,.5)"; for (const y of [-s * 0.3, s * 0.3]) circ(-s * 0.6, y, s * 0.04);
  },
  spider(s, ap) {
    const [b, acc] = ap.colors, L = ap.long ? 1.4 : 1;
    for (let k = 0; k < 4; k++) {
      const a = -0.9 + k * 0.6;
      line([0, -s * 0.3, Math.cos(a) * s * 0.45 * L, -s * 0.3 + Math.sin(a) * s * 0.35 * L], s * 0.03, b);
      line([0, -s * 0.3, -Math.cos(a) * s * 0.45 * L, -s * 0.3 + Math.sin(a) * s * 0.35 * L], s * 0.03, b);
    }
    c.fillStyle = b; circ(0, -s * 0.3, s * 0.12);
    c.fillStyle = acc || b; ell(-s * 0.02, -s * 0.52, s * 0.15, s * 0.2);
    if (acc) { c.fillStyle = b; ell(-s * 0.02, -s * 0.52, s * 0.15, s * 0.04); }
  },
  snail(s, ap) {                                            // カタツムリ・巻き貝（shell: 二枚貝）
    const [shell, body] = ap.colors;
    if (ap.shell) {
      c.fillStyle = shell; c.beginPath(); c.ellipse(0, -s * 0.12, s * 0.35, s * 0.24, 0, Math.PI, 0); c.fill();
      c.strokeStyle = P.mixHex(shell, "#000000", 0.3); c.lineWidth = Math.max(0.5, s * 0.03);
      for (let k = 1; k <= 2; k++) { c.beginPath(); c.ellipse(0, -s * 0.12, s * 0.35 * k / 3, s * 0.24 * k / 3, 0, Math.PI, 0); c.stroke(); }
      return;
    }
    c.fillStyle = body || shell; ell(s * 0.05, -s * 0.06, s * 0.42, s * 0.07);
    line([s * 0.35, -s * 0.1, s * 0.45, -s * 0.3], s * 0.03, body || shell);
    c.fillStyle = shell; circ(-s * 0.05, -s * 0.3, s * 0.24);
    c.strokeStyle = P.mixHex(shell, "#000000", 0.35); c.lineWidth = Math.max(0.5, s * 0.04);
    c.beginPath(); c.arc(-s * 0.05, -s * 0.3, s * 0.14, 0, Math.PI * 1.6); c.stroke();
  },
  shrimp(s, ap) {
    const [b, line2] = ap.colors;
    c.globalAlpha = 0.75;
    c.strokeStyle = b; c.lineWidth = Math.max(0.8, s * 0.14); c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, s * 0.3, Math.PI * 0.9, Math.PI * 2.1); c.stroke();
    line([s * 0.28, -s * 0.05, s * 0.7, -s * 0.3], s * 0.015, line2 || b);
    c.globalAlpha = 1;
  },
  crab(s, ap) {
    const [b, sub] = ap.colors;
    for (const k of [-1, 1]) for (let j = 0; j < 3; j++) line([k * s * 0.2, -s * 0.15, k * s * (0.42 + j * 0.05), -s * (0.02 - j * 0.04)], s * 0.04, sub || b);
    c.fillStyle = b; ell(0, -s * 0.2, s * 0.3, s * 0.18);
    circ(-s * 0.32, -s * 0.38, s * 0.1); circ(s * 0.32, -s * 0.38, s * 0.1);
    c.fillStyle = "#111"; circ(-s * 0.08, -s * 0.36, s * 0.03); circ(s * 0.08, -s * 0.36, s * 0.03);
  },
  fly(s, ap) {                                              // ハエ・アブ・カ（long: ガガンボ）
    const [b, acc] = ap.colors;
    c.fillStyle = WING; ell(-s * 0.1, -s * 0.3, s * 0.25, s * 0.1, -0.5); ell(-s * 0.1, -s * 0.18, s * 0.25, s * 0.1, 0.3);
    c.fillStyle = b; ell(0, -s * 0.18, s * 0.28, s * 0.13);
    if (acc) { c.fillStyle = acc; ell(-s * 0.08, -s * 0.18, s * 0.06, s * 0.12); }
    circ(s * 0.28, -s * 0.2, s * 0.1);
    if (ap.long) for (const x of [-0.1, 0.05, 0.2]) line([x * s, -s * 0.1, x * s - s * 0.2, s * 0.4], s * 0.02, b);
  },
  bee(s, ap) {                                              // ハチ（long: スズメバチ・アシナガバチ）
    const [b, stripe] = ap.colors, L = ap.long ? 1.25 : 1;
    c.fillStyle = WING; ell(-s * 0.05, -s * 0.38, s * 0.22, s * 0.1, -0.6);
    c.fillStyle = b; ell(-s * 0.18 * L, -s * 0.2, s * 0.26 * L, s * 0.16);
    c.fillStyle = stripe; for (let k = 0; k < 2; k++) c.fillRect(-s * (0.26 + k * 0.14) * L, -s * 0.34, s * 0.06, s * 0.28);
    c.fillStyle = b; circ(s * 0.14, -s * 0.22, s * 0.12); circ(s * 0.32, -s * 0.22, s * 0.09);
  },
  ant(s, ap) {
    c.fillStyle = ap.colors[0];
    for (let k = 0; k < 4; k++) {
      const x = k * s * 2.4 - s * 3.6, y = -s * 0.4 - (k % 2) * s * 0.3;
      circ(x - s * 0.5, y, s * 0.3); circ(x, y, s * 0.22); circ(x + s * 0.45, y, s * 0.25);
    }
  },
  pillbug(s, ap) {
    c.fillStyle = ap.colors[0];
    c.beginPath(); c.ellipse(0, 0, s * 0.6, s * 0.45, 0, Math.PI, 0); c.fill();
    c.strokeStyle = "rgba(255,255,255,.3)"; c.lineWidth = 0.6;
    for (let k = -2; k <= 2; k++) { c.beginPath(); c.moveTo(k * s * 0.18, 0); c.lineTo(k * s * 0.16, -s * 0.42); c.stroke(); }
  },
  worm(s, ap) {
    const pts = [];
    for (let k = 0; k <= 8; k++) pts.push(-s / 2 + k * s / 8, -s * 0.06 - Math.sin(k * 1.1) * s * 0.08);
    line(pts, s * 0.12, ap.colors[0]);
  },
  ladybug(s, ap) {
    const [b, dot] = ap.colors;
    c.fillStyle = b; c.beginPath(); c.ellipse(0, 0, s * 0.6, s * 0.5, 0, Math.PI, 0); c.fill();
    c.fillStyle = dot; circ(s * 0.6, -s * 0.12, s * 0.2); circ(-s * 0.2, -s * 0.25, s * 0.1); circ(s * 0.2, -s * 0.3, s * 0.1);
  },
  cicada(s, ap) {
    const [b, wing] = ap.colors;
    c.fillStyle = wing; c.globalAlpha = 0.7; ell(-s * 0.05, -s * 0.2, s * 0.22, s * 0.55, 0.15); c.globalAlpha = 1;
    c.fillStyle = b; ell(0, -s * 0.35, s * 0.17, s * 0.32); circ(0, -s * 0.7, s * 0.15);
  },
  cricket(s, ap) {
    const b = ap.colors[0];
    c.fillStyle = b; ell(0, -s * 0.2, s * 0.4, s * 0.17);
    line([-s * 0.1, -s * 0.2, -s * 0.35, -s * 0.5, -s * 0.5, 0], s * 0.07, b);
    line([s * 0.38, -s * 0.25, s * 0.9, -s * 0.7], s * 0.03, b);
  },
  mantis(s, ap) {
    const b = ap.colors[0];
    line([-s * 0.5, -s * 0.2, 0, -s * 0.3, s * 0.2, -s * 0.7], s * 0.1, b);
    line([s * 0.15, -s * 0.55, s * 0.35, -s * 0.5, s * 0.3, -s * 0.35], s * 0.06, b);
    line([-s * 0.2, -s * 0.25, -s * 0.3, 0], s * 0.04, b); line([0, -s * 0.3, 0.05 * s, 0], s * 0.04, b);
    c.fillStyle = b; ell(s * 0.22, -s * 0.75, s * 0.08, s * 0.06);
  },
  beetle(s, ap) {
    const b = ap.colors[0];
    c.fillStyle = b; ell(0, -s * 0.4, s * 0.45, s * 0.35); circ(s * 0.45, -s * 0.42, s * 0.2);
    c.strokeStyle = "rgba(255,255,255,.25)"; c.lineWidth = 0.6; c.beginPath(); c.moveTo(-s * 0.4, -s * 0.4); c.lineTo(s * 0.35, -s * 0.4); c.stroke();
    if (ap.spots && ap.colors[1]) { c.fillStyle = ap.colors[1]; for (let k = 0; k < 5; k++) circ(-s * 0.3 + k * s * 0.15, -s * (0.35 + (k % 2) * 0.12), s * 0.05); }
    if (ap.antenna) line([s * 0.55, -s * 0.5, s * 0.9, -s * 0.9, s * 1.2, -s * 0.75], s * 0.03, b);   // カミキリの長い触角
    if (ap.horn) line([s * 0.55, -s * 0.45, s * 0.85, -s * 0.8, s * 0.95, -s * 0.7], s * 0.1, b);
    if (ap.jaws) { line([s * 0.6, -s * 0.45, s * 0.95, -s * 0.6], s * 0.08, b); line([s * 0.6, -s * 0.38, s * 0.95, -s * 0.25], s * 0.08, b); }
  },
  firefly(s, ap) {
    const [b, light] = ap.colors;
    glow(0, 0, s * 3, "rgba(232,242,122,.7)");
    c.fillStyle = b; ell(0, 0, s * 0.5, s * 0.3);
    c.fillStyle = light; circ(-s * 0.35, 0, s * 0.3);
  },
  mushroom(s, ap) {
    const [cap, stem] = ap.colors;
    if (ap.glow) glow(0, -s * 0.6, s * 1.6, "rgba(190,255,190,.45)");
    c.fillStyle = stem; c.fillRect(-s * 0.12, -s * 0.6, s * 0.24, s * 0.6);
    c.fillStyle = cap; c.beginPath(); c.ellipse(0, -s * 0.6, s * 0.48, s * 0.36, 0, Math.PI, 0); c.fill();
  },
  slime(s, ap) {
    c.fillStyle = ap.colors[0];
    const r = rnd("slime");
    for (let k = 0; k < 9; k++) {
      const x = (r() - 0.5) * s, h = s * (0.3 + r() * 0.4);
      c.fillRect(x - 0.3, -h, 0.6, h); circ(x, -h, s * 0.1);
    }
  },
  cordyceps(s, ap) {
    for (let k = -1; k <= 1; k++) line([k * s * 0.15, 0, k * s * 0.2, -s * (0.8 - Math.abs(k) * 0.2)], s * 0.08, ap.colors[0]);
  },
  // 蔦: 幹の横から上へのぼるつる。秋に紅葉（autumn）・初夏に花（flowers）・秋に実（berries）
  ivy(s, ap) {
    const [leafCol, accent] = ap.colors, r = rnd(leafCol + (ap.autumn ? "a" : "") + (ap.flowers ? "f" : ""));
    const red = ap.autumn && (MONTH === 9 || MONTH === 10);
    const len = ap.len || s * 2.6, pts = [], seg = Math.max(4, Math.round(len / (s * 0.3)));
    for (let k = 0; k <= seg; k++) {
      const u = k / seg;
      pts.push(Math.sin(u * len / s * 2.2 + r() * 0.5) * s * 0.08, -u * len);
    }
    line(pts, s * 0.05, P.mixHex(leafCol, "#3a2a1a", 0.5));
    for (let k = 1; k < pts.length / 2; k++) {
      const x = pts[k * 2], y = pts[k * 2 + 1], side = k % 2 ? 1 : -1;
      const col = red ? P.mixHex(accent, "#e0a040", r() * 0.4) : P.mixHex(leafCol, k % 3 ? "#ffffff" : "#102010", 0.12);
      c.fillStyle = col;
      ell(x + side * s * 0.16, y, s * 0.15, s * 0.1, side * 0.6);
      ell(x + side * s * 0.1, y - s * 0.1, s * 0.1, s * 0.07, side * 0.2);
      if (ap.flowers && (MONTH === 4 || MONTH === 5) && k % 3 === 0) {
        c.fillStyle = accent;
        for (let q = 0; q < 5; q++) ell(x - side * s * 0.12 + Math.cos(q * 1.257) * s * 0.06, y + Math.sin(q * 1.257) * s * 0.06, s * 0.05, s * 0.025, q * 1.257);
      }
      if (ap.berries && (MONTH === 8 || MONTH === 9) && k % 2 === 0) {
        for (let q = 0; q < 3; q++) { c.fillStyle = P.mixHex(accent, q % 2 ? "#e0e8ff" : "#8a3aa0", 0.3); circ(x - side * s * (0.08 + q * 0.05), y + s * 0.08 + (q % 2) * s * 0.05, s * 0.045); }
      }
    }
  },
  moss(s, ap) {
    const col = ap.colors[0];
    if (ap.glow) glow(0, -s * 0.1, s * 1.4, "rgba(170,240,90,.55)");
    const r = rnd(col);
    for (let k = 0; k < 7; k++) {
      c.fillStyle = P.mixHex(col, k % 2 ? "#ffffff" : "#203010", 0.15);
      ell((r() - 0.5) * s * 1.4, -s * 0.08, s * (0.25 + r() * 0.2), s * (0.1 + r() * 0.08));
    }
    if (ap.spiky) for (let k = 0; k < 8; k++) line([(k - 4) * s * 0.15, 0, (k - 4) * s * 0.16, -s * 0.35], s * 0.05, col);
  },
  flower(s, ap) {
    const [leaf, bloom, center] = ap.colors;
    switch (ap.flower) {
      case "rosette":
        c.fillStyle = leaf;
        for (let k = 0; k < 6; k++) ell(Math.cos(k) * s * 0.3, -s * 0.06, s * 0.28, s * 0.08, k);
        break;
      case "bud":
        c.fillStyle = leaf; ell(-s * 0.2, -s * 0.15, s * 0.18, s * 0.12, -0.5); ell(s * 0.2, -s * 0.15, s * 0.18, s * 0.12, 0.5);
        c.fillStyle = bloom; circ(0, -s * 0.3, s * 0.2);
        break;
      case "plume":
        for (let k = -1; k <= 1; k++) {
          const tx = k * s * 0.18, ty = -s * (0.9 + Math.abs(k) * -0.1);
          line([k * s * 0.05, 0, tx, ty], s * 0.04, leaf);
          c.fillStyle = bloom; ell(tx - s * 0.06, ty + s * 0.08, s * 0.07, s * 0.16, 0.5);
        }
        break;
      case "fern":
        for (let k = -1; k <= 1; k++) {
          c.strokeStyle = leaf; c.lineWidth = Math.max(0.8, s * 0.06);
          c.beginPath(); c.moveTo(k * s * 0.1, 0); c.quadraticCurveTo(k * s * 0.15, -s * 0.6, k * s * 0.2 + s * 0.08, -s * 0.6);
          c.arc(k * s * 0.2 + s * 0.04, -s * 0.6, s * 0.06, 0, Math.PI * 1.6); c.stroke();
        }
        break;
      case "spathe":
        c.fillStyle = leaf; ell(-s * 0.2, -s * 0.3, s * 0.12, s * 0.32, -0.3);
        c.fillStyle = bloom; ell(s * 0.05, -s * 0.4, s * 0.16, s * 0.3, 0.15);
        c.fillStyle = center; ell(s * 0.05, -s * 0.38, s * 0.04, s * 0.12);
        break;
      case "lily": {
        line([0, 0, s * 0.05, -s * 0.8], s * 0.05, leaf);
        c.fillStyle = leaf; ell(-s * 0.1, -s * 0.35, s * 0.15, s * 0.04, 0.5);
        c.fillStyle = bloom;
        for (let k = 0; k < 6; k++) ell(s * 0.05 + Math.cos(k * 1.05) * s * 0.14, -s * 0.85 + Math.sin(k * 1.05) * s * 0.1, s * 0.14, s * 0.06, k * 1.05);
        c.fillStyle = center; circ(s * 0.05, -s * 0.85, s * 0.05);
        break;
      }
      case "hood":
        c.fillStyle = leaf; ell(s * 0.25, -s * 0.15, s * 0.2, s * 0.1, 0.3);
        c.fillStyle = bloom; c.beginPath(); c.ellipse(0, -s * 0.3, s * 0.2, s * 0.3, 0, Math.PI * 0.9, Math.PI * 2.1); c.fill();
        break;
      case "droop":
        c.strokeStyle = leaf; c.lineWidth = Math.max(0.8, s * 0.05);
        c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(s * 0.05, -s * 0.8, s * 0.25, -s * 0.7); c.stroke();
        c.fillStyle = leaf; ell(-s * 0.15, -s * 0.05, s * 0.22, s * 0.06, 0.2);
        c.fillStyle = bloom;
        for (const a of [-0.9, -0.3, 0.3]) ell(s * 0.25 + Math.cos(a - 1.2) * s * 0.1, -s * 0.72 + Math.sin(a - 1.2) * s * 0.12, s * 0.04, s * 0.13, a);
        break;
      case "daisy": {                     // 舌状の花びらが放射状（タンポポ・ノギク・ニリンソウ）
        line([0, 0, s * 0.03, -s * 0.55], s * 0.05, leaf);
        c.fillStyle = leaf; ell(-s * 0.18, -s * 0.06, s * 0.2, s * 0.05, 0.2); ell(s * 0.18, -s * 0.05, s * 0.18, s * 0.05, -0.2);
        c.fillStyle = bloom;
        for (let k = 0; k < 10; k++) ell(s * 0.03 + Math.cos(k * 0.628) * s * 0.12, -s * 0.6 + Math.sin(k * 0.628) * s * 0.07, s * 0.09, s * 0.035, k * 0.628);
        c.fillStyle = center || P.mixHex(bloom, "#c09020", 0.5); circ(s * 0.03, -s * 0.6, s * 0.06);
        break;
      }
      case "cluster": {                   // 小さな花がいくつも（スミレ・ドクダミ・オミナエシ・ハギ）
        const r = rnd(bloom + leaf);
        for (let k = -1; k <= 1; k++) line([k * s * 0.08, 0, k * s * 0.2, -s * (0.35 + 0.15 * (1 - Math.abs(k)))], s * 0.04, leaf);
        c.fillStyle = leaf; ell(0, -s * 0.06, s * 0.28, s * 0.07);
        for (let k = 0; k < 9; k++) {
          c.fillStyle = k % 3 ? bloom : P.mixHex(bloom, "#ffffff", 0.25);
          circ((r() - 0.5) * s * 0.55, -s * (0.35 + r() * 0.25), s * (0.05 + r() * 0.03));
        }
        if (center) { c.fillStyle = center; circ(0, -s * 0.5, s * 0.03); }
        break;
      }
      case "spike": {                     // 花が穂になる（ワレモコウ・オカトラノオ）
        line([0, 0, s * 0.04, -s * 0.9], s * 0.04, leaf);
        c.fillStyle = leaf; ell(-s * 0.14, -s * 0.3, s * 0.16, s * 0.04, 0.4); ell(s * 0.14, -s * 0.45, s * 0.14, s * 0.04, -0.4);
        c.fillStyle = bloom;
        for (let k = 0; k < 6; k++) ell(s * 0.04 + (k % 2 ? 0.02 : -0.02) * s, -s * (0.92 - k * 0.05), s * (0.05 + k * 0.006), s * 0.035);
        break;
      }
      case "bell": {                      // 釣り鐘の花が下向きに（ホタルブクロ・リンドウ・ギボウシ）
        c.strokeStyle = leaf; c.lineWidth = Math.max(0.8, s * 0.05);
        c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(s * 0.02, -s * 0.75, s * 0.2, -s * 0.72); c.stroke();
        c.fillStyle = leaf; ell(-s * 0.14, -s * 0.12, s * 0.18, s * 0.05, 0.3);
        c.fillStyle = bloom;
        for (const [x, y] of [[s * 0.2, -s * 0.66], [s * 0.06, -s * 0.48], [s * 0.18, -s * 0.36]]) {
          c.beginPath(); c.moveTo(x - s * 0.06, y - s * 0.02); c.lineTo(x - s * 0.08, y + s * 0.13); c.lineTo(x + s * 0.08, y + s * 0.13); c.lineTo(x + s * 0.06, y - s * 0.02); c.closePath(); c.fill();
        }
        break;
      }
      default:
        line([0, 0, 0, -s * 0.6], s * 0.05, leaf); c.fillStyle = bloom || "#e8e0f0"; circ(0, -s * 0.65, s * 0.15);
    }
  },
};

// ---------- 置き場所 ----------
function placeAt(place, r, geo, n) {
  const { groundY, H, U, worldW, river, anchors } = geo;
  const living = anchors.filter(a => a.living);
  const pickAnchor = (list) => list.length ? list[Math.floor(r() * list.length)] : null;
  const groundBand = () => groundY + 3 * U + r() * ((river ? river.top : groundY + 16 * U) - groundY - 5 * U);
  switch (place) {
    case "water":
      if (!river) return null;
      return { wx: r() * worldW, y: river.top + (river.bottom - river.top) * (0.35 + r() * 0.45) };
    case "bank":
      return { wx: r() * worldW, y: river ? river.top - 1 * U : groundY + 5 * U };
    case "surface":                         // 水面に浮かぶ（カモなど）
      if (!river) return null;
      return { wx: r() * worldW, y: river.top + (river.bottom - river.top) * (0.15 + r() * 0.3) };
    case "air":
      return { wx: r() * worldW, y: groundY - H * (0.25 + 0.4 * r()) };
    case "air_river":
      return river ? { wx: r() * worldW, y: river.top - (6 + 22 * r()) * U } : { wx: r() * worldW, y: groundY - H * (0.06 + 0.1 * r()) };
    case "tree": {
      const a = pickAnchor(living.filter(a => a.size > 0.2)) || pickAnchor(living);
      if (!a) return { wx: r() * worldW, y: groundBand() };
      const ang = -Math.PI * (0.15 + 0.7 * r());
      return { wx: a.wx + Math.cos(ang) * a.crownR * 0.85, y: a.crownY + Math.sin(ang) * a.crownR * 0.85, behind: false };
    }
    case "trunk": {
      const a = pickAnchor(anchors.filter(a => a.living || a.stage === "dead"));
      if (!a) return { wx: r() * worldW, y: groundBand() };
      const side = r() < 0.5 ? -1 : 1;
      return { wx: a.wx + side * a.trunkW * 0.55, y: a.by - a.th * (0.18 + 0.25 * r()), flip: side > 0 };
    }
    case "oldtree": case "oldtrunk": case "oldbase": {   // 古木の枝・幹・根元（古木がなければ普通の木。T-11）
      const olds = anchors.filter(a => a.old);
      if (!olds.length) return placeAt(place === "oldtree" ? "tree" : place === "oldtrunk" ? "trunk" : "log", r, geo, n);
      const a = pickAnchor(olds), side = r() < 0.5 ? -1 : 1;
      if (place === "oldtree") {
        const ang = -Math.PI * (0.15 + 0.7 * r());
        return { wx: a.wx + Math.cos(ang) * a.crownR * 0.8, y: a.crownY + Math.sin(ang) * a.crownR * 0.8 };
      }
      if (place === "oldtrunk") return { wx: a.wx + side * a.trunkW * 0.5, y: a.by - a.th * (0.08 + 0.25 * r()), flip: side > 0 };
      return { wx: a.wx + side * a.trunkW * (0.7 + 0.6 * r()), y: a.by + 1 * U };
    }
    case "climb": {                         // 幹の根元から樹冠の下までのぼる（蔦）。len は上へのびる長さ
      const a = pickAnchor(anchors.filter(a => (a.living || a.stage === "dead") && a.size > 0.15));
      if (!a) return null;
      const side = r() < 0.5 ? -1 : 1;
      return { wx: a.wx + side * a.trunkW * (0.2 + 0.25 * r()), y: a.by - 1 * U, flip: side > 0,
               len: a.th * (a.stage === "dead" ? 0.55 : 0.3) * (0.6 + 0.4 * r()) };
    }
    case "log": {
      const a = pickAnchor(anchors.filter(a => a.stage === "fallen" || a.stage === "dead"));
      if (a && a.stage === "fallen") return { wx: a.wx + (r() - 0.5) * a.logLen * 0.8, y: a.by - a.logThick * 0.9 };
      if (a) return { wx: a.wx + (r() < 0.5 ? -1 : 1) * a.trunkW * 0.8, y: a.by - a.th * 0.1 * r() };
      const b = pickAnchor(living);
      if (b) return { wx: b.wx + (r() - 0.5) * b.trunkW * 4, y: b.by + 2 * U };
      return { wx: r() * worldW, y: groundBand() };
    }
    default:
      return { wx: r() * worldW, y: groundBand() };
  }
}

// ---------- 動き ----------
// 形ごとの動き方。t が undefined なら止まった絵。
const MOVE = {
  fish: "swim", eel: "swim",
  bird: "perch", woodpecker: "perch", owl: "bob", heron: "wade", pheasant: "walk",
  swallow: "fly", bat: "fly", glider: "bob", duck: "paddle", raptor: "soar",
  quad: "walk", rabbit: "hop", mouse: "walk", squirrel: "climb",
  frog: "hop", toad: "hop", cricket: "hop", lizard: "walk", snake: "walk",
  butterfly: "flutter", firefly: "glow", dragonfly: "dart",
  moth: "flutter", grasshopper: "hop", caterpillar: "walk", strider: "dart", spider: "bob", snail: "walk",
  shrimp: "swim", crab: "walk", fly: "dart", bee: "dart",
  ant: "walk", pillbug: "walk", worm: "walk", ladybug: "walk", beetle: "walk",
  cicada: "still", mantis: "sway", flower: "sway", moss: "still", ivy: "still", mushroom: "still", slime: "pulse", cordyceps: "still",
};
const ease = (u) => u * u * (3 - 2 * u);
const flap = (t, rate, ph) => [0, 1, 2, 1][Math.floor((t + ph) * rate * 4) & 3];   // 羽ばたき: 1秒に rate 回、上→水平→下→水平
const tri = (n, m) => { const k = ((n % (2 * m)) + 2 * m) % (2 * m); return k < m ? k : 2 * m - k; };   // 0..m..0 の往復
function motion(it, geo) {
  const m = { dx: 0, dy: 0, flip: it.flip, sy: 1, rot: 0, shear: 0, a: 1, x: null, wing: null };   // wing: 羽ばたきのポーズ（0 上・1 水平・2 下）
  const t = geo.t;
  if (t === undefined) return m;
  const U = geo.U, ph = it.ph, s = it.s, v = (ph * 7.3) % 1;
  switch (MOVE[it.ap.shape] || "still") {
    case "swim": {                          // 行ったり来たり
      const p = t * (0.1 + v * 0.12) + ph * 6;
      m.dx = Math.sin(p) * (25 + v * 30) * U; m.flip = Math.cos(p) < 0;
      m.dy = Math.sin(t * 0.9 + ph) * 1.2 * U; m.rot = Math.sin(t * (it.ap.shape === "eel" ? 3 : 1.6) + ph) * 0.06;
      break;
    }
    case "perch": {                         // ちょんちょん跳ねて、ときどき飛んで戻ってくる
      const C = 22 + v * 25, u = (t + ph * 10) % C;
      m.dy = -Math.pow(Math.max(0, Math.sin(t * 2.2 + ph)), 12) * 2.5 * U;
      if (u > C - 3.2) {
        const f = (u - (C - 3.2)) / 3.2, dir = v < 0.5 ? -1 : 1;
        m.dx = Math.sin(f * Math.PI) * 70 * U * dir; m.dy -= Math.sin(f * Math.PI) * 32 * U;
        m.flip = f < 0.5 ? dir < 0 : dir > 0;
        m.wing = f > 0.42 && f < 0.58 ? 1 : flap(t, 4.5, ph);          // 羽ばたいて飛び、いちばん高い所で少し滑空
      }
      break;
    }
    case "bob": m.rot = Math.sin(t * 0.7 + ph) * 0.08; break;
    case "paddle": {                        // カモ: ゆっくり水面を行き来する
      const p = t * (0.05 + v * 0.05) + ph * 6;
      m.dx = Math.sin(p) * (30 + v * 30) * U; m.flip = Math.cos(p) < 0;
      m.dy = Math.sin(t * 1.3 + ph) * 0.6 * U;
      break;
    }
    case "soar": {                          // トビ: 空に大きな輪を描く（ほとんど羽ばたかない）
      const p = t * (0.12 + v * 0.06) + ph * 6, R = (50 + v * 40) * U;
      m.dx = Math.cos(p) * R; m.dy = Math.sin(p) * R * 0.25; m.flip = Math.sin(p) > 0;
      m.rot = Math.cos(p) * 0.12;
      m.wing = (t + ph * 7) % 9 < 1.6 ? flap(t, 2, ph) : 1;          // ほとんど滑空。ときどき数回羽ばたく
      break;
    }
    case "wade": {                          // サギ: ほとんど動かず、たまに一歩
      const n = Math.floor((t + ph * 9) / (6 + v * 4)), f = ease(Math.min(1, ((t + ph * 9) % (6 + v * 4)) / 1.2));
      m.dx = (tri(n, 3) + (tri(n + 1, 3) - tri(n, 3)) * f) * 4 * U;
      break;
    }
    case "fly": {                           // 画面を横切る
      const span = geo.W + 80 * U, dir = v < 0.5 ? -1 : 1, sp = (45 + v * 35) * U;
      const base = ((ph * 997 + dir * t * sp) % span + span) % span - 40 * U;
      m.x = base; m.flip = dir < 0;
      m.dy = Math.sin(t * 1.6 + ph) * 10 * U;
      // コウモリはせわしなく羽ばたき続ける。ツバメは数回羽ばたいては滑空する
      m.wing = it.ap.shape === "bat" ? flap(t, 5, ph) : (t * 0.8 + ph) % 1.6 < 1 ? flap(t, 3.5, ph) : 1;
      break;
    }
    case "walk": {                          // うろうろ歩く（小さいものほど狭く）
      const range = Math.min(40 * U, s * 3), p = t * (0.12 + v * 0.1) + ph * 5;
      m.dx = Math.sin(p) * range; m.flip = Math.cos(p) < 0;
      m.dy = -Math.abs(Math.sin(t * 7 + ph)) * Math.min(1.2 * U, s * 0.06);
      break;
    }
    case "hop": {                           // 数秒おきにぴょんと跳ぶ
      const C = 3 + v * 4, n = Math.floor((t + ph * 5) / C), u = (t + ph * 5) % C;
      const a = tri(n, 3), b = tri(n + 1, 3), f = u < 0.5 ? u / 0.5 : 1;
      m.dx = (a + (b - a) * f) * s * 0.9;
      m.dy = u < 0.5 ? -Math.sin(f * Math.PI) * s * 0.9 : 0;
      m.flip = b < a;
      break;
    }
    case "climb": {                         // 幹を上り下り（止まりながら）
      const p = t * 0.35 + ph * 4, step = Math.floor(p), f = ease(Math.min(1, (p - step) * 2.5));
      m.dy = -(tri(step, 3) + (tri(step + 1, 3) - tri(step, 3)) * f) * 6 * U;
      m.rot = tri(step + 1, 3) > tri(step, 3) ? -0.25 : 0.2;
      break;
    }
    case "flutter": {                       // ひらひら
      m.dx = Math.sin(t * 0.35 + ph) * 30 * U + Math.sin(t * 1.3 + ph * 2) * 6 * U;
      m.dy = Math.sin(t * 2.1 + ph) * 7 * U - 4 * U;
      m.sy = 0.3 + 0.7 * Math.abs(Math.cos(t * 13 + ph));
      m.flip = Math.cos(t * 0.35 + ph) < 0;
      break;
    }
    case "glow":                            // 明滅
      m.a = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.8 + ph * 3), 2);
      m.dx = Math.sin(t * 0.3 + ph) * 12 * U; m.dy = Math.sin(t * 0.5 + ph) * 5 * U;
      break;
    case "dart": {                          // 止まって、すっと移動
      const n = Math.floor((t + ph * 3) / 3.5), u = ((t + ph * 3) % 3.5) / 3.5;
      const wp = (k) => { const r = rnd(it.id + it.k + "wp" + k); return [(r() - 0.5) * 70 * U, (r() - 0.5) * 24 * U]; };
      const [x0, y0] = wp(n), [x1, y1] = wp(n + 1), f = u < 0.82 ? 0 : ease((u - 0.82) / 0.18);
      m.dx = x0 + (x1 - x0) * f + Math.sin(t * 17 + ph) * 0.6 * U; m.dy = y0 + (y1 - y0) * f;
      m.flip = x1 < x0;
      break;
    }
    case "sway": m.shear = (geo.amp || 0) * 3 * Math.sin(t * 1.3 + ph); break;
    case "pulse": m.sy = 1 + 0.06 * Math.sin(t * 0.8 + ph); break;
  }
  return m;
}

// ---------- 天気（雨・雪・落ち葉） ----------
function drawWeather(ctx, geo) {
  if (geo.t === undefined) return;
  c = ctx;
  const { W, H, U, t } = geo, w = geo.weather, slant = Math.min(0.5, 0.08 + (geo.windMs || 0) * 0.03);
  if (w === "雨" || w === "雷") {
    c.fillStyle = "rgba(70,85,100,.13)"; c.fillRect(0, 0, W, H);    // 雨の日は少し暗く
    const n = Math.round(W * H / 2000);
    c.strokeStyle = "rgba(120,145,170,.5)"; c.lineWidth = Math.max(0.8, 0.9 * U); c.lineCap = "round";
    c.beginPath();
    for (let k = 0; k < n; k++) {
      const r = rnd("rain" + k), sp = (300 + r() * 140) * U, len = (8 + r() * 6) * U, span = H + len * 2;
      const y = ((r() * span + t * sp) % span) - len;
      const x = ((r() * W * 1.4 + (y + len) * slant) % (W * 1.4)) - W * 0.2;
      c.moveTo(x, y); c.lineTo(x - len * slant, y - len);
    }
    c.stroke();
    if (w === "雷") {                        // ときどき光る
      const u = (t + 3) % 11;
      if (u < 0.12 || (u > 0.25 && u < 0.33)) { c.fillStyle = "rgba(255,255,250,.35)"; c.fillRect(0, 0, W, H); }
    }
  } else if (w === "雪") {
    const n = Math.round(W * H / 2600);
    c.fillStyle = "rgba(255,255,255,.9)";
    for (let k = 0; k < n; k++) {
      const r = rnd("snow" + k), sp = (14 + r() * 22) * U, rad = (0.8 + r() * 1.6) * U, span = H + 10 * U;
      const y = ((r() * span + t * sp) % span) - 5 * U;
      const x = ((r() * W * 1.2 + y * slant + Math.sin(t * 0.8 + k) * 6 * U) % (W * 1.2) + W * 1.2) % (W * 1.2) - W * 0.1;
      circ(x, y, rad);
    }
  }
  // 葉が舞う。枚数は 季節 × 落ち葉の段階 × 風。雪が積もったら止まる
  //   秋: 紅葉色がたくさん（落ち葉の段階2で以前と同じ量）
  //   春夏: 落ち葉の段階があれば緑の葉がたまに数枚 / 冬: 乾いた茶色の葉が少し
  const au = P.autumnAmount(geo.doy), lit = geo.litter || 0;
  const amount = Math.max(au * (0.5 + 0.25 * lit), 0.08 * lit);
  if (amount > 0.05 && P.snowAmount(geo.doy) < 0.5) {
    const winter = geo.month === 11 || geo.month <= 1;
    const n = Math.round((4 + (geo.windMs || 0) * 2) * amount * W / 420);
    for (let k = 0; k < n; k++) {
      const r = rnd("leaf" + k), sp = (10 + r() * 14) * U, span = geo.groundY + 20 * U;
      const y = ((r() * span + t * sp) % span) - 10 * U;
      const drift = (geo.windMs || 2) * 4 * U;
      const x = ((r() * W * 1.3 + t * drift + Math.sin(t * 1.4 + k) * 10 * U) % (W * 1.3) + W * 1.3) % (W * 1.3) - W * 0.15;
      const pal = r() < au ? ["#c8642e", "#d9a03a", "#b5482c"] : (winter || au > 0) ? ["#8a6a48", "#9c7b52", "#7a5c3e"] : ["#6f9a48", "#88ad55", "#5d8a3e"];
      c.fillStyle = pal[k % 3];
      ell(x, y, 2.4 * U, 1.2 * U * Math.abs(Math.cos(t * 3 + k)) + 0.3, t * 2 + k);
    }
  }
}

// ---------- 生き物と植物 ----------
function drawLife(ctx, F, i, geo) {
  if (!F.life) return [];
  c = ctx;
  MONTH = geo.month;
  const day = F.life.daily[i], res = new Set(day.res), seen = new Set(day.seen);
  const items = [];
  // 種が多いので、分類ごとに描く数に上限を設ける（今日見かけたもの → 珍しいもの を優先）
  const CAP = { "魚": 16, "虫": 18 };
  const ids = [...new Set([...day.seen, ...day.res])];
  const order = ids.map((id, k) => [seen.has(id) ? 0 : 1, -F.life.species[id].rarity, k, id]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const shown = {};
  for (const [, , , id] of order) {
    const sp = F.life.species[id], ap = appearance(F, id);
    if (!ap || sp.form === "繁茂") continue;
    const cap = CAP[sp.category];
    if (cap !== undefined && (shown[sp.category] = (shown[sp.category] || 0) + 1) > cap) continue;
    const resident = res.has(id);
    // 住んでいない種は、その日に見かけた回数だけ描く（通話した日に鳥が何羽も来るのが見えるように。T-14）
    const n = resident ? ap.count : Math.min(5, (day.sn && day.sn[id]) || 1);
    for (let k = 0; k < n; k++) {
      items.push({ id, sp, ap, k, status: resident ? (sp.form === "営巣" ? "巣を作っている" : "住んでいる") : "今日見かけた",
                   nest: resident && sp.form === "営巣" && k === 0 });
    }
  }
  for (const [id, ab] of Object.entries(day.flora)) {
    const sp = F.life.species[id], ap = appearance(F, id);
    if (!ap || ap.shape === "none" || !inSeason(sp, geo.month)) continue;
    const n = Math.min(6, Math.max(1, Math.round(ab * ap.count / 3)));
    for (let k = 0; k < n; k++) items.push({ id, sp, ap, k, status: "茂っている", amount: ab });
  }
  // キノコの本数（見た目だけ。雷のあと・オフィスソフトを使った週に増える。T-15）
  // 形・色は、いま茂っているキノコの種から（なければシイタケ）。半分は倒木・根元、半分は地面に
  if (day.mush) {
    let looks = Object.keys(day.flora).filter(id => F.life.species[id].category === "菌類" &&
      inSeason(F.life.species[id], geo.month) && (appearance(F, id) || {}).shape === "mushroom");
    if (!looks.length && F.life.species["FUNGI-001"]) looks = ["FUNGI-001"];
    const why = (day.mush_why || []).join("・");
    const n = Math.min(40, day.mush);
    for (let k = 0; k < n && looks.length; k++) {
      const id = looks[k % looks.length];
      items.push({ id, sp: F.life.species[id], ap: { ...appearance(F, id), place: k % 2 ? "ground" : "log" }, k: 100 + k,
                   status: `キノコ ${day.mush}本` + (why ? `（${why}）` : "") });
    }
  }
  // 開発・制作のアプリを使った週の蔦と苔（見た目だけ。T-18）。半分は幹の蔦、半分は倒木・地面の苔
  //   形・色は、いま茂っている蔦・苔の種から（なければキヅタ・ハイゴケ）
  if (day.green) {
    const grown = (cat, pre) => Object.keys(day.flora).filter(id => {
      const sp = F.life.species[id];
      return sp && (pre ? id.startsWith(pre) : sp.category === cat) && inSeason(sp, geo.month);
    });
    let vines = grown(null, "VIN-"), mosses = grown("苔");
    if (!vines.length && F.life.species["VIN-001"]) vines = ["VIN-001"];
    if (!mosses.length && F.life.species["MOSS-002"]) mosses = ["MOSS-002"];
    for (let k = 0; k < Math.min(24, day.green); k++) {
      const list = k % 2 ? mosses : vines;
      if (!list.length) continue;
      const id = list[k % list.length], ap = appearance(F, id);
      items.push({ id, sp: F.life.species[id], ap: { ...ap, place: k % 2 ? (k % 4 === 1 ? "log" : "ground") : "climb" }, k: 200 + k,
                   status: "開発・制作の時間で育った蔦と苔" });
    }
  }
  // 地面に近いもの（奥）から順に
  const placed = [];
  for (const it of items) {
    const r = rnd(it.id + "#" + it.k);
    const p = placeAt(it.ap.place, r, geo, it.k);
    if (!p) continue;
    const x = geo.sx(p.wx);
    if (x < -40 * geo.U || x > geo.W + 40 * geo.U) continue;
    if (p.len) it.ap = { ...it.ap, len: p.len };
    placed.push({ ...it, x, y: p.y, flip: p.flip ?? r() < 0.5, s: it.ap.size * SCALE * geo.U * (0.85 + r() * 0.3), ph: r() * 6.283 });
  }
  placed.sort((a, b) => a.y - b.y);
  const hits = [];
  for (const it of placed) {
    const draw = SHAPES[it.ap.shape] || SHAPES.beetle;
    const m = motion(it, geo);
    const x = m.x ?? it.x + m.dx, y = it.y + m.dy;
    // geo.drawItem: 描き方を差し替える（ドット絵の forest-pixel.js）。
    //   paint(g) は g の (0,0) を足元として、この生き物（巣があれば巣も）を右向きで描く
    if (geo.drawItem) {
      const nest = () => { c.fillStyle = "#8a6a44"; ell(0, it.s * 0.05, it.s * 0.55, it.s * 0.22); c.fillStyle = "#6a4f30"; ell(0, -it.s * 0.02, it.s * 0.4, it.s * 0.1); };
      const flying = m.wing !== null && m.wing !== undefined;
      if (it.nest && flying)                          // 飛んでいる間、巣はその場に残す
        geo.drawItem({ ...it, nest: true, ap: { shape: "nest", size: it.ap.size } }, it.x, it.y, { flip: false, a: 1, wing: null }, (g) => { const prev = c; c = g; nest(); c = prev; });
      geo.drawItem(flying ? { ...it, nest: false } : it, x, y, m, (g) => {
        const prev = c; c = g; NO_GLOW = true;
        if (it.nest && !flying) nest();
        draw(it.s, it.ap, m.wing);
        c = prev; NO_GLOW = false;
      });
      const w = it.s * (it.ap.shape === "ant" ? 5 : 0.8), h = it.s * 1.1;
      hits.push({ box: [x - w, y - h, x + w, y + it.s * 0.3], life: { id: it.id, status: it.status, amount: it.amount } });
      continue;
    }
    if (it.nest) {                                    // 巣
      c.fillStyle = "#8a6a44"; ell(it.x, it.y + it.s * 0.05, it.s * 0.55, it.s * 0.22);
      c.fillStyle = "#6a4f30"; ell(it.x, it.y - it.s * 0.02, it.s * 0.4, it.s * 0.1);
    }
    c.save(); c.translate(x, y);
    if (m.shear) c.transform(1, 0, -m.shear, 1, 0, 0);
    if (m.rot) c.rotate(m.rot);
    if (m.flip) c.scale(-1, 1);
    if (m.sy !== 1) c.scale(1, m.sy);
    if (m.a !== 1) c.globalAlpha = m.a;
    draw(it.s, it.ap, m.wing);
    c.restore();
    c.globalAlpha = 1;
    const w = it.s * (it.ap.shape === "ant" ? 5 : 0.8), h = it.s * 1.1;
    hits.push({ box: [x - w, y - h, x + w, y + it.s * 0.3], life: { id: it.id, status: it.status, amount: it.amount } });
  }
  return hits;
}

// ---------- 図鑑の絵 ----------
// 1種ぶんの絵を、余白を切り落とした canvas で返す（種ごとにキャッシュ）。
function hex2hsl(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = (max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  }
  return [h, s * 100, l * 100];
}
function specimen(F, id) {
  F._spec = F._spec || {};
  if (F._spec[id]) return F._spec[id];
  const ap = appearance(F, id);
  const N = 320, cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const g = cv.getContext("2d");
  c = g;
  if (ap.tree) {                                      // 樹木: 森の木と同じ描き方で1本
    P.setCtx(g);
    const o = { size: ap.big ? 0.75 : 0.55, vigor: 1, hours: 0, stage: "tree" };
    const t = { species: ap.tree, color: hex2hsl(ap.colors[0]), title: id, process: id, gen: 0 };
    P.drawTree(o, t, N / 2, N * 0.92, 1.25, 200);
    if (ap.blossom || ap.redleaf) {
      const th = P.treeH(o, 1.25), cy = N * 0.92 - th * 0.54, rr = th * 0.34, r = rnd(id + "flw");
      g.fillStyle = ap.colors[1];
      for (let k = 0; k < 14; k++) circ(N / 2 + (r() - 0.5) * rr * 1.8, cy + (r() - 0.5) * rr * 1.4, rr * (ap.blossom ? 0.15 : 0.22));
    }
  } else {
    const draw = SHAPES[ap.shape] || SHAPES.beetle;
    g.save(); g.translate(N / 2, ap.shape === "fish" || ap.shape === "eel" ? N / 2 : N * 0.7);
    const keep = MONTH;
    MONTH = ap.autumn ? 9 : ap.berries ? 8 : ap.flowers ? 4 : 6;   // 図鑑の絵は、いちばんその種らしい季節で
    draw(N * 0.3, ap);
    MONTH = keep;
    g.restore();
  }
  g.globalAlpha = 1;
  // 描かれた範囲を探して切り出す
  const px = g.getImageData(0, 0, N, N).data;
  let x0 = N, y0 = N, x1 = 0, y1 = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (px[(y * N + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const out = document.createElement("canvas");
  if (x1 < x0) { out.width = out.height = 1; return (F._spec[id] = out); }
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext("2d").drawImage(cv, -x0, -y0);
  return (F._spec[id] = out);
}

function tooltip(hit, F, compact) {
  const sp = F.life.species[hit.life.id];
  if (compact) return `<b>${sp.name}</b><br>${hit.life.status}`;
  const rare = "★".repeat(sp.rarity - 1);
  return `<b>${sp.name}</b> <span class="muted">${sp.category}${rare ? " " + rare : ""}</span><br>${hit.life.status}` +
         `<br><span class="muted">${sp.description}</span>`;
}

// 1種を、足元 (x, y)・大きさ s・羽ばたきのポーズ wing で描く（羽ばたきの確かめ用）
function drawPose(g, F, id, x, y, s, wing, flip = false) {
  const ap = appearance(F, id), draw = SHAPES[ap.shape] || SHAPES.beetle, prev = c;
  c = g; g.save(); g.translate(x, y); if (flip) g.scale(-1, 1);
  draw(s, ap, wing); g.restore(); c = prev;
}
window.ForestLife = { riverGeom, drawRiver, drawLife, drawWeather, tooltip, specimen, drawPose };
})();
