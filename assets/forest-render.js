// 森の描画（index.html と widget.html で共有）
//
//   const hits = ForestRender.draw(ctx, FOREST, dayIndex, width, height, { horizon: 0.42 });
//   ForestRender.hitTest(hits, x, y) → { o, t } | null
//   ForestRender.tooltipHTML(hit, FOREST, dayIndex, compact)
//
// 大きさは高さ 520px を基準に、キャンバスの高さに比例させる。
// 描かれるものは、空・丘・地面の質感（季節だけで変わる背景）を除いて、すべてログから計算された値で決まる。
(function () {
"use strict";

const BASE_H = 520;
const STAGE_JA = { grass: "草", sapling: "若木", tree: "成木", declining: "衰退", dead: "立ち枯れ", fallen: "倒木" };
const SPECIES_JA = { broadleaf: "広葉樹", conifer: "針葉樹", birch: "白樺", round: "丸い木" };
const SEASON_JA = ["冬", "冬", "春", "春", "春", "夏", "夏", "夏", "秋", "秋", "秋", "冬"];
// 月ごとの地面の色（Phase 2 で積算気温による季節に置き換える）
const GROUND = ["#e4e9e6", "#e2e8e1", "#c4d39b", "#9dca72", "#86bf62", "#74b257", "#6aa84f", "#70a54e",
                "#8ea955", "#b2a45a", "#b39a63", "#d8ddd8"];

// ---------- 小道具 ----------
function hashStr(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lerp = (a, b, t) => a + (b - a) * t;
function hex2rgb(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
function rgb2hex(c) { return "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); }
function mixHex(a, b, t) { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A.map((v, i) => lerp(v, B[i], t))); }
function lerpHue(a, b, t) { const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; }
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(0)},${s.toFixed(0)}%,${l.toFixed(0)}%,${a})`;
function parseDate(s) { return new Date(s + "T00:00:00"); }
function dayOfYear(d) { return Math.floor((d - new Date(d.getFullYear(), 0, 1)) / 864e5) + 1; }
function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 864e5); }

function groundColor(d) {
  const m = d.getMonth(), dim = new Date(d.getFullYear(), m + 1, 0).getDate();
  return mixHex(GROUND[m], GROUND[(m + 1) % 12], (d.getDate() - 1) / dim);
}
// 紅葉: 10/1 から色づき、11/10 にピーク、12/10 から戻って 1/10 に消える
function autumnAmount(doy) {
  if (doy >= 274 && doy < 314) return (doy - 274) / 40;
  if (doy >= 314 && doy < 344) return 1;
  if (doy >= 344) return 1 - (doy - 344) / 31;
  if (doy < 10) return Math.max(0, 1 - (doy + 21) / 31);
  return 0;
}
// 積雪: 12/1〜12/15 で積もり、2月末まで、3/15 までに解ける
function snowAmount(doy) {
  if (doy >= 335 && doy < 349) return (doy - 335) / 14;
  if (doy >= 349 || doy <= 59) return 1;
  if (doy <= 74) return 1 - (doy - 59) / 15;
  return 0;
}
// 芽吹き: 4〜5月は葉が明るい
function springAmount(doy) {
  if (doy >= 91 && doy < 110) return (doy - 91) / 19;
  if (doy >= 110 && doy < 140) return 1;
  if (doy >= 140 && doy < 170) return 1 - (doy - 140) / 30;
  return 0;
}

// 日ごとの「それまでに若木になった木の数」（遠景の木立の濃さに使う）
function establishedCounts(F) {
  if (F._est) return F._est;
  const dates = Object.values(F.trees).map(t => t.established).filter(Boolean).sort();
  let k = 0;
  F._est = F.dates.map(ds => { while (k < dates.length && dates[k] <= ds) k++; return k; });
  return F._est;
}

// ---------- 部品 ----------
let ctx = null;

// ---------- 動き（寄りの構図だけ） ----------
// anim.t は秒、anim.amp は風の強さから決まる揺れ幅（0 なら止まった絵）
let anim = { t: 0, amp: 0 };
function swayShear(phase, k) {
  if (!anim.amp) return 0;
  const t = anim.t;
  const gust = 0.6 + 0.4 * Math.sin(t * 0.23 + phase * 0.37) * Math.sin(t * 0.071 + 1.3);   // ときどき吹く強い風
  return anim.amp * k * (0.35 + gust * (0.6 * Math.sin(t * 1.25 + phase) + 0.25 * Math.sin(t * 2.9 + phase * 1.7)));
}
// 根元 (by) を軸に横へたわませる
function withSway(by, s, fn) {
  if (!s) return fn();
  ctx.save(); ctx.transform(1, 0, -s, 1, s * by, 0);
  const res = fn();
  ctx.restore();
  return res;
}
const phaseOf = (key) => (hashStr(key) % 1000) / 159;

function disc(x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2); ctx.fill(); }
function shadow(x, by, w) {
  ctx.fillStyle = "rgba(30,45,25,.16)";
  ctx.beginPath(); ctx.ellipse(x, by, w, w * 0.22, 0, 0, Math.PI * 2); ctx.fill();
}
function trunk(x, by, w, h, col) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, by); ctx.lineTo(x - w * 0.28, by - h);
  ctx.lineTo(x + w * 0.28, by - h); ctx.lineTo(x + w / 2, by);
  ctx.closePath(); ctx.fill();
}
const treeH = (o, sc) => (40 + 300 * o.size) * sc;
const logThickness = (o, sc) => Math.max(4 * sc, treeH(o, sc) * 0.09);

function leafColor(t, doy, vigor) {
  let [h, s, l] = t.color;
  if (t.species !== "conifer") {
    const a = autumnAmount(doy);
    if (a > 0) {
      const target = 18 + (hashStr(t.title) % 34);     // 木ごとに赤〜黄色
      h = lerpHue(h, target, a * 0.85); s = lerp(s, 68, a); l = lerp(l, 47, a);
    }
  }
  l += springAmount(doy) * 9;
  const w = 1 - vigor;                                   // 衰退: 茶色に寄せる
  h = lerpHue(h, 34, w); s = lerp(s, 32, w); l = lerp(l, 40, w);
  return [h, s, l];
}

// 遠景の木立。若木になった木が増えるほど濃くなる（k 番目の木の位置は固定なので、増えても動かない）
function drawTreeline(W, horizon, gHex, doy, count, U) {
  const a = autumnAmount(doy), snow = snowAmount(doy);
  let far = mixHex(gHex, "#7f9db0", 0.55), near = mixHex(gHex, "#3f5f45", 0.45);
  if (a > 0) { far = mixHex(far, "#b39a72", a * 0.35); near = mixHex(near, "#9a6f3a", a * 0.4); }
  if (snow > 0) { far = mixHex(far, "#dfe7ea", snow * 0.5); near = mixHex(near, "#cfd8d8", snow * 0.45); }
  for (const row of [0, 1]) {
    ctx.fillStyle = row ? near : far;
    for (let k = row; k < count; k += 2) {
      const r = rng(k * 7919 + 17);
      const x = r() * W, h = (16 + r() * 26) * U * (row ? 1.1 : 0.85);
      const y = horizon + (row ? 5 : -1) * U;
      if (r() < 0.5) {
        ctx.beginPath(); ctx.moveTo(x - h * 0.3, y); ctx.lineTo(x, y - h); ctx.lineTo(x + h * 0.3, y); ctx.closePath(); ctx.fill();
      } else {
        disc(x, y - h * 0.55, h * 0.36); disc(x - h * 0.2, y - h * 0.3, h * 0.26); disc(x + h * 0.2, y - h * 0.3, h * 0.26);
        ctx.fillRect(x - h * 0.4, y - h * 0.3, h * 0.8, h * 0.3);
      }
    }
  }
}

// 地面の質感（季節だけで変わる背景）
function drawGroundTexture(W, H, horizon, gHex, U) {
  const r = rng(4242), n = Math.round(160 * W / 1300 * (H / BASE_H));
  ctx.strokeStyle = mixHex(gHex, "#2f4a2a", 0.2); ctx.lineCap = "round";
  for (let k = 0; k < n; k++) {
    const depth = r(), x = r() * W, y = horizon + 8 * U + depth * (H - horizon - 8 * U);
    const s = (0.45 + 0.55 * depth) * U * 4;
    ctx.lineWidth = Math.max(0.6, s * 0.3);
    ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x - s * 0.6, y - s * 1.2);
    ctx.moveTo(x, y); ctx.lineTo(x, y - s * 1.6); ctx.moveTo(x + s, y); ctx.lineTo(x + s * 0.6, y - s * 1.2); ctx.stroke();
  }
}

// 木の根元の下草。量はその木の累計プレイ時間で決まる。枯れた木の下にも残る（光が入って茂る）
function drawUnderstory(o, t, x, by, sc, doy) {
  const n = Math.min(15, Math.round(2 + Math.log1p(o.hours) * 2.2));
  const r = rng(hashStr(t.process + "#" + t.gen + "u"));
  const spread = Math.max(18 * sc, treeH(o, sc) * (o.stage === "fallen" ? 0.55 : 0.5));
  const a = autumnAmount(doy), snow = snowAmount(doy);
  for (let k = 0; k < n; k++) {
    const dx = (r() * 2 - 1) * spread, dy = r() * 12 * sc;
    const sz = (7 + r() * 11) * sc * (0.75 + 0.6 * o.size);
    let h = 95 + r() * 40, s = 32 + r() * 15, l = 27 + r() * 12;
    if (a > 0) { h = lerpHue(h, 40 + r() * 15, a * 0.6); s = lerp(s, 50, a * 0.6); l = lerp(l, 38, a * 0.5); }
    if (snow > 0) { s = lerp(s, 12, snow * 0.6); l = lerp(l, 62, snow * 0.45); }
    const bx = x + dx, base = by + dy;
    if (r() < 0.45) {                                     // シダ
      ctx.strokeStyle = hsl(h, s, l); ctx.lineWidth = Math.max(1, sz * 0.16); ctx.lineCap = "round";
      for (let f = -2; f <= 2; f++) {
        ctx.beginPath(); ctx.moveTo(bx, base);
        ctx.quadraticCurveTo(bx + f * sz * 0.25, base - sz * 0.9, bx + f * sz * 0.55, base - sz * (0.9 - Math.abs(f) * 0.15));
        ctx.stroke();
      }
    } else {                                              // 茂み
      ctx.fillStyle = hsl(h, s, l - 4);
      disc(bx - sz * 0.45, base - sz * 0.3, sz * 0.45); disc(bx + sz * 0.45, base - sz * 0.3, sz * 0.45);
      ctx.fillStyle = hsl(h, s, l + 3); disc(bx, base - sz * 0.5, sz * 0.55);
      if (snow > 0.3) { ctx.fillStyle = `rgba(255,255,255,${0.85 * snow})`; ctx.beginPath(); ctx.ellipse(bx, base - sz * 0.95, sz * 0.4, sz * 0.15, 0, 0, Math.PI * 2); ctx.fill(); }
    }
  }
}

function drawGrass(o, t, x, by, sc) {
  const r = rng(hashStr(t.process));
  const n = 5 + Math.min(6, Math.round(o.hours * 2));
  const h = (10 + Math.min(16, o.hours * 4)) * sc;
  const [hh, ss, ll] = t.color;
  ctx.strokeStyle = hsl(hh, ss + 10, ll + 12);
  ctx.lineWidth = Math.max(1, 2.2 * sc); ctx.lineCap = "round";
  for (let k = 0; k < n; k++) {
    const bx = x + (k - n / 2) * 2.6 * sc, lean = (r() - 0.5) * 10 * sc;
    ctx.beginPath(); ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + lean * 0.3, by - h * 0.6, bx + lean, by - h * (0.7 + r() * 0.3));
    ctx.stroke();
  }
  return [x - n * 1.5 * sc - 4, by - h - 4, x + n * 1.5 * sc + 4, by + 3];
}

function drawLog(o, t, x, by, sc) {
  const th = treeH(o, sc), len = th * 0.8, thick = logThickness(o, sc);
  const r = rng(hashStr(t.process + "log"));
  shadow(x, by, len * 0.55);
  ctx.fillStyle = "#7a6249";
  ctx.beginPath(); ctx.roundRect(x - len / 2, by - thick, len, thick, thick / 2); ctx.fill();
  ctx.fillStyle = "#c6a57a"; ctx.strokeStyle = "#7a6249"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.ellipse(x + len / 2, by - thick / 2, thick * 0.32, thick / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "rgba(110,150,70,.75)";                // 苔
  for (let k = 0; k < 6; k++) disc(x - len / 2 + r() * len * 0.85, by - thick + r() * thick * 0.35, thick * (0.12 + r() * 0.14));
  return [x - len / 2, by - thick - 2, x + len / 2 + thick * 0.3, by + 2];
}

function drawDead(o, t, x, by, sc) {
  const th = treeH(o, sc) * 0.85;
  const r = rng(hashStr(t.process + "dead"));
  shadow(x, by, th * 0.12);
  trunk(x, by, th * 0.09, th, "#8d857b");
  ctx.strokeStyle = "#8d857b"; ctx.lineCap = "round";
  for (let k = 0; k < 4; k++) {
    const y = by - th * (0.45 + k * 0.13), side = k % 2 ? 1 : -1, len = th * (0.18 + r() * 0.12);
    ctx.lineWidth = Math.max(1, th * 0.025);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + side * len, y - len * (0.5 + r() * 0.4)); ctx.stroke();
  }
  return [x - th * 0.3, by - th, x + th * 0.3, by];
}

function drawTree(o, t, x, by, sc, doy) {
  const th = treeH(o, sc);
  const k = 0.55 + 0.45 * o.vigor;                      // 衰退すると葉が減る
  const r = rng(hashStr(t.process + t.gen));
  const [h, s, l] = leafColor(t, doy, o.vigor);
  const snow = snowAmount(doy);
  const leafA = 0.55 + 0.45 * o.vigor;
  const dark = hsl(h, s, l - 8, leafA), light = hsl(h, s, l, leafA), lighter = hsl(h, s, l + 6, leafA);
  const snowCol = `rgba(255,255,255,${0.9 * snow})`;
  let hw;
  shadow(x, by, th * 0.26);

  if (t.species === "conifer") {
    trunk(x, by, th * 0.08, th * 0.25, "#5b4330");
    for (let j = 0; j < 4; j++) {
      const base = by - th * (0.14 + j * 0.19), top = base - th * 0.36, w = th * (0.31 - j * 0.055) * k;
      ctx.fillStyle = j % 2 ? light : dark;
      ctx.beginPath(); ctx.moveTo(x - w, base); ctx.lineTo(x, top); ctx.lineTo(x + w, base); ctx.closePath(); ctx.fill();
      if (snow > 0) {
        ctx.fillStyle = snowCol;
        ctx.beginPath(); ctx.moveTo(x - w * 0.35, top + th * 0.13); ctx.lineTo(x, top); ctx.lineTo(x + w * 0.35, top + th * 0.13); ctx.closePath(); ctx.fill();
      }
    }
    hw = th * 0.31;
  } else if (t.species === "birch") {
    trunk(x, by, th * 0.065, th * 0.78, "#ebe6dc");
    ctx.fillStyle = "#3d3a36";
    for (let j = 0; j < 5; j++) ctx.fillRect(x - th * 0.02, by - th * (0.1 + r() * 0.6), th * 0.03 * (0.5 + r()), Math.max(1, th * 0.012));
    const cy = by - th * 0.72;
    [[-0.14, 0.1, 0.14], [0.14, 0.07, 0.14], [0, -0.06, 0.17], [-0.05, 0.18, 0.11]].forEach(([dx, dy, rr], j) => {
      ctx.fillStyle = j === 2 ? light : dark;
      ctx.beginPath(); ctx.ellipse(x + dx * th * k, cy + dy * th, rr * th * k, rr * th * 1.7 * k, 0, 0, Math.PI * 2); ctx.fill();
    });
    if (snow > 0) { ctx.fillStyle = snowCol; ctx.beginPath(); ctx.ellipse(x, cy - th * 0.31 * k, th * 0.08 * k, th * 0.035, 0, 0, Math.PI * 2); ctx.fill(); }
    hw = th * 0.3 * k;
  } else if (t.species === "round") {
    trunk(x, by, th * 0.1, th * 0.32, "#6b4f36");
    const cy = by - th * 0.54, R = th * 0.34 * k;
    ctx.fillStyle = dark;
    [[-0.62, 0.25], [0.62, 0.25], [0, 0.4], [-0.35, -0.45], [0.4, -0.4]].forEach(([dx, dy]) => disc(x + dx * R, cy + dy * R, R * 0.6));
    ctx.fillStyle = light; disc(x, cy, R);
    ctx.fillStyle = lighter; disc(x - R * 0.25, cy - R * 0.3, R * 0.45);
    if (snow > 0) { ctx.fillStyle = snowCol; ctx.beginPath(); ctx.ellipse(x, cy - R * 0.95, R * 0.6, R * 0.25, 0, 0, Math.PI * 2); ctx.fill(); }
    hw = R * 1.25;
  } else { // broadleaf
    trunk(x, by, th * 0.1, th * 0.55, "#6b4f36");
    const cy = by - th * 0.64, R = th * 0.32 * k;
    const blobs = [[-0.6, 0.1], [0.6, 0.1], [-0.35, 0.4], [0.35, 0.4], [-0.3, -0.35], [0.3, -0.3], [0, -0.45], [0, 0.05]];
    blobs.forEach(([dx, dy], j) => {
      ctx.fillStyle = j < 4 ? dark : j < 7 ? light : lighter;
      disc(x + (dx + (r() - 0.5) * 0.15) * R, cy + (dy + (r() - 0.5) * 0.15) * R, R * (0.58 + r() * 0.15));
    });
    if (snow > 0) { ctx.fillStyle = snowCol; ctx.beginPath(); ctx.ellipse(x, cy - R * 0.95, R * 0.55, R * 0.18, 0, 0, Math.PI * 2); ctx.fill(); }
    hw = R * 1.35;
  }
  return [x - hw, by - th, x + hw, by];
}

// ---------- 全体 ----------
function draw(context, F, i, W, H, opts = {}) {
  ctx = context;
  const U = H / BASE_H;
  const ds = F.dates[i], d = parseDate(ds), doy = dayOfYear(d);
  const gHex = groundColor(d), horizon = H * (opts.horizon ?? 0.42);

  // 空（常に昼）
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#9ccff0"); sky.addColorStop(1, "#e3f3fa");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, horizon + 2);
  // 丘
  [[mixHex(gHex, "#8aa9bb", 0.5), 40, 170, 0], [mixHex(gHex, "#46663f", 0.2), 16, 120, 2]].forEach(([col, lift, wl, ph]) => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, horizon + 2);
    for (let x = 0; x <= W; x += 6) ctx.lineTo(x, horizon - (lift + 18 * Math.sin(x / (wl * U) + ph) + 9 * Math.sin(x / (47 * U) + ph * 3)) * U);
    ctx.lineTo(W, horizon + 2); ctx.closePath(); ctx.fill();
  });
  // 地面 → 遠景の木立（地面の奥の縁に立つ）→ 地面の質感
  const gr = ctx.createLinearGradient(0, horizon, 0, H);
  gr.addColorStop(0, mixHex(gHex, "#3f5f45", 0.18)); gr.addColorStop(0.25, gHex); gr.addColorStop(1, mixHex(gHex, "#2f4a2a", 0.08));
  ctx.fillStyle = gr; ctx.fillRect(0, horizon, W, H - horizon);
  drawTreeline(W, horizon, gHex, doy, Math.min(260, 6 + establishedCounts(F)[i] * 9), U);
  drawGroundTexture(W, H, horizon, gHex, U);

  // 木（奥から手前へ。同じ位置なら倒木を先に＝苗床の上に若木）
  const snap = F.days[i].map(([id, stage, hours, size, vigor, days, last, grow]) => ({ id, stage, hours, size, vigor, days, last, grow }));
  const byId = Object.fromEntries(snap.map(o => [o.id, o]));
  snap.sort((a, b) => (F.trees[a.id].depth - F.trees[b.id].depth) || ((a.stage === "fallen" ? 0 : 1) - (b.stage === "fallen" ? 0 : 1)));
  const hits = [];
  const margin = W * 0.035;
  for (const o of snap) {
    const t = F.trees[o.id];
    const sc = (0.45 + 0.55 * t.depth) * U;
    const x = margin + t.x * (W - 2 * margin);
    let by = horizon + 14 * U + t.depth * (H - horizon - 30 * U);
    let box;
    if (o.stage === "grass") box = drawGrass(o, t, x, by, sc);
    else if (o.stage === "fallen") box = drawLog(o, t, x, by, sc);
    else if (o.stage === "dead") box = drawDead(o, t, x, by, sc);
    else {
      const nursery = t.nursery_of && byId[t.nursery_of];
      if (nursery) by -= logThickness(nursery, sc) * 0.8;
      box = drawTree(o, t, x, by, sc, doy);
    }
    if (o.stage !== "grass") drawUnderstory(o, t, x, by, sc, doy);
    hits.push({ box, o, t });
  }
  return hits;
}

// 1つの木（草・倒木・立ち枯れ含む）を描いて当たり判定の箱を返す
function drawObject(o, t, x, by, sc, doy, byId, understory = true) {
  let box;
  const ph = phaseOf(t.process + t.gen);
  if (o.stage === "grass") return withSway(by, swayShear(ph, 2.2), () => drawGrass(o, t, x, by, sc));
  if (o.stage === "fallen") box = drawLog(o, t, x, by, sc);
  else if (o.stage === "dead") box = withSway(by, swayShear(ph, 0.2), () => drawDead(o, t, x, by, sc));
  else {
    const nursery = t.nursery_of && byId[t.nursery_of];
    if (nursery) by -= logThickness(nursery, sc) * 0.8;
    // 若木はよくしなり、大きな木ほどゆっくり小さく揺れる
    const k = o.stage === "sapling" ? 1.6 : o.stage === "declining" ? 0.7 : 1.15 - 0.45 * o.size;
    box = withSway(by, swayShear(ph, k), () => drawTree(o, t, x, by, sc, doy));
  }
  if (understory) withSway(by, swayShear(ph + 2, 1.3), () => drawUnderstory(o, t, x, by, sc, doy));
  return box;
}

// ---------- 寄りの構図（暫定の小窓用。concepts.html の A 案） ----------
// 木を x 座標順に横一列に並べ、根元の目線で数本だけ見せる。pan で横に移動する。
//   const { hits, pan } = ForestRender.drawCloseup(ctx, F, i, W, H, { pan });
//   pan が null なら一番大きい木を中央に置く。
const CLOSEUP_BASE_H = 300;
// 小窓は毎コマ呼ぶので、同じ日・同じ大きさなら前の並びを使い回す（中身は書き換えないこと）
const layoutMemo = new WeakMap();
function closeupLayout(F, i, W, H) {
  const day = F.days[i], m = layoutMemo.get(day);
  if (m && m.W === W && m.H === H) return m.res;
  const res = closeupLayoutRaw(F, i, W, H);
  layoutMemo.set(day, { W, H, res });
  return res;
}
function closeupLayoutRaw(F, i, W, H) {
  const U = H / CLOSEUP_BASE_H;
  const snap = F.days[i].map(([id, stage, hours, size, vigor, days, last, grow]) => ({ id, stage, hours, size, vigor, days, last, grow }));
  const objs = snap.filter(o => o.stage !== "grass")
    .sort((a, b) => F.trees[a.id].x - F.trees[b.id].x || (a.stage === "fallen" ? -1 : 0) - (b.stage === "fallen" ? -1 : 0));
  const spacing = 105 * U;
  objs.forEach((o, k) => { o.wx = 60 * U + k * spacing + (F.trees[o.id].depth < 0.5 ? 30 * U : 0); });
  const worldW = 120 * U + Math.max(0, objs.length - 1) * spacing;
  return { U, snap, objs, worldW };
}
function closeupPanRange(F, i, W, H) {
  const { worldW } = closeupLayout(F, i, W, H);
  return Math.max(0, worldW - W);
}
// opts.t（秒）を渡すと動く絵になる（風・水・生き物）。渡さなければ止まった絵。
// opts.wrap: 森の右端と左端をつなげて輪にする（pan に上限・下限がなくなる）。
//   木が少なくて画面に収まる森では輪にしない（戻り値の wrap で分かる）。
// opts.cache に {} を渡すと、動かない奥（空・遠景）を使い回す。
function drawCloseup(context, F, i, W, H, opts = {}) {
  ctx = context;
  const { U, snap, objs, worldW } = closeupLayout(F, i, W, H);
  const byId = Object.fromEntries(snap.map(o => [o.id, o]));
  const d = parseDate(F.dates[i]), doy = dayOfYear(d), g = groundColor(d);
  const groundY = H * 0.8;
  const LF = window.ForestLife;            // 生き物と川（forest-life.js を読み込んでいれば）
  const env = (F.life && F.life.daily[i] && F.life.daily[i].env) || {};
  // 強い風が吹いた日（env.gust）は、平均の風速が弱くても大きく揺らす
  const windMs = Math.max(env.wind ?? (env.weather === "強風" ? 12 : 2.5), env.gust ? 10 : 0);
  const moving = opts.t !== undefined && opts.t !== null;
  anim = { t: moving ? opts.t : 0, amp: moving ? Math.min(0.1, 0.018 + windMs * 0.008) : 0 };

  let pan = opts.pan;
  if (pan === null || pan === undefined) {
    const big = objs.reduce((m, o) => (!m || o.size > m.size ? o : m), null);
    pan = big ? big.wx - W / 2 : 0;
  }
  const M = 150 * U;                                   // 画面外の描き足し幅
  // 画面に収まりきらない森だけ輪にする。輪の一周が短すぎると同じ木が2本見えるので、
  // そのときは端と端のあいだに空き地を入れて一周を伸ばす
  const wrap = !!opts.wrap && worldW > W;
  const loop = Math.max(worldW, W + 2 * M);
  if (!wrap) pan = Math.max(0, Math.min(Math.max(0, worldW - W), pan));
  // 世界の x → 画面の x。輪のときは、画面に近いほうの写しを選ぶ
  const sx = wrap
    ? (wx) => { const x = (((wx - pan) % loop) + loop) % loop; return x > W + M ? x - loop : x; }
    : (wx) => wx - pan;

  const hits = [];
  const sc = 0.72 * U;
  // 生き物の止まり場所になる木（パンしても変わらないよう、画面外も含めて全部）
  const anchors = objs.map(o => {
    const t = F.trees[o.id], back = t.depth < 0.5, s2 = sc * (back ? 0.72 : 1);
    const by = groundY - (back ? 16 * U : 0), th = treeH(o, s2);
    const living = ["sapling", "tree", "declining"].includes(o.stage);
    return { id: o.id, wx: o.wx, by, th, size: o.size, stage: o.stage, living,
             old: living && (o.grow ?? o.hours) >= ((F.thresholds || {}).old_tree_hours || 500),   // 古木（T-11）
             crownY: by - th * 0.64, crownR: th * 0.3 * (0.55 + 0.45 * o.vigor),
             trunkW: th * 0.1, logLen: th * 0.8, logThick: logThickness(o, s2) };
  });
  const geo = { W, H, U, groundY, worldW, pan, sx, wrap, doy, month: d.getMonth(), anchors,
                river: LF ? LF.riverGeom(F, i, groundY, H) : null,
                t: moving ? opts.t : undefined, amp: anim.amp, windMs, weather: env.weather, litter: env.litter || 0 };

  // 奥（空・遠景）。動かないので、同じ日・同じ位置ならキャッシュを貼るだけ
  const cache = opts.cache;
  // 遠景は pan の 0.3 倍しか動かないので、1px 単位で使い回せば自動スクロール中もほぼ描き直さない
  const key = [F.dates[i], F.dates.length, Math.round(pan * 0.3), W, H].join("|");
  if (cache && cache.key === key) {
    ctx.drawImage(cache.canvas, 0, 0, W, H);
    hits.push(...cache.hits);
  } else {
    let target = context;
    if (cache) {
      const dpr = context.getTransform().a || 1;
      cache.canvas = cache.canvas || document.createElement("canvas");
      const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
      target = cache.canvas.getContext("2d");
      if (cache.canvas.width !== cw || cache.canvas.height !== ch || !target.reset) {
        cache.canvas.width = cw; cache.canvas.height = ch;
      } else {
        target.reset();        // 大きさが同じなら描き場所は作り直さず、絵と状態だけ消す
      }
      target.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx = target;
    const bh = drawCloseupBack(F, i, W, H, U, groundY, worldW, pan, g, doy, geo, LF);
    hits.push(...bh);
    ctx = context;
    if (cache) { cache.key = key; cache.hits = bh; ctx.drawImage(cache.canvas, 0, 0, W, H); }
  }
  const layer = (back) => {
    for (const o of objs) {
      const t = F.trees[o.id];
      if ((t.depth < 0.5) !== back) continue;
      const x = sx(o.wx);
      if (x < -M || x > W + M) continue;
      const box = drawObject(o, t, x, groundY - (back ? 16 * U : 0), sc * (back ? 0.72 : 1), doy, byId);
      hits.push({ box, o, t });
    }
  };
  drawBackHill(objs, F, W, U, groundY, pan, sx, wrap, loop, sc, g);
  layer(true);
  ctx.fillStyle = "rgba(225,240,240,.22)"; ctx.fillRect(0, 0, W, H);   // 奥の層を少し霞ませる（丘も一緒に）
  // 地面
  ctx.fillStyle = g; ctx.fillRect(0, groundY - 2 * U, W, H - groundY + 2 * U);
  ctx.strokeStyle = mixHex(g, "#2f4a2a", 0.3); ctx.lineWidth = 1.5 * U;
  const step = 7 * U;
  for (let x = -(((pan % step) + step) % step); x < W; x += step) {
    const r = rng(Math.floor((x + pan) / step));
    const h = (3 + r() * 6) * U, lean = swayShear((x + pan) * 0.012, 2.4) * h;
    ctx.beginPath(); ctx.moveTo(x, groundY); ctx.lineTo(x + (r() * 3 - 1.5) * U + lean, groundY - h); ctx.stroke();
  }
  if (LF) LF.drawRiver(ctx, geo);
  layer(false);
  // 草（閾値未満のタイトル）は手前の地面に
  for (const o of snap) {
    if (o.stage !== "grass") continue;
    const t = F.trees[o.id];
    const box = drawGrass(o, t, sx(60 * U + t.x * (worldW - 120 * U)), groundY + 9 * U, 1.1 * U);
    hits.push({ box, o, t });
  }
  if (LF) hits.push(...LF.drawLife(ctx, F, i, geo));
  if (LF && LF.drawWeather) LF.drawWeather(ctx, geo);
  ctx = context;
  return { hits, pan, worldW, wrap };
}

// 奥の層の丘: 奥の木（根元が地面より 16U 上）はこの上に立つ。下に何もないと宙に浮いて見えたので。
// forest-pixel.js の丘と同じ形（なだらかな起伏＋奥の木の根元で少し盛り上げる）。輪のときは一周で継ぎ目が出ないよう周期を合わせる
function drawBackHill(objs, F, W, U, groundY, pan, sx, wrap, loop, sc, g) {
  const backBy = groundY - 16 * U, period = wrap ? loop : 4000 * U;
  const k1 = Math.max(1, Math.round(period / (70 * U))), k2 = Math.max(1, Math.round(period / (27 * U)));
  const step = Math.max(1, U), n = Math.ceil(W / step) + 2, tops = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const wx = pan + (k - 1) * step;
    tops[k] = backBy - 3 * U + 2.5 * U * Math.sin(2 * Math.PI * k1 * wx / period) + 1.2 * U * Math.sin(2 * Math.PI * k2 * wx / period + 1);
  }
  for (const o of objs) {
    if (F.trees[o.id].depth >= 0.5) continue;
    const x = sx(o.wx), w = Math.max(6 * U, treeH(o, sc * 0.72) * 0.35);
    if (x < -w || x > W + w) continue;
    for (let k = Math.max(0, Math.floor((x - w) / step) + 1); k < n && (k - 1) * step <= x + w; k++) {
      const dx = (k - 1) * step - x;
      if (Math.abs(dx) <= w) tops[k] = Math.min(tops[k], backBy + 0.5 * U - 2 * U * (1 - (dx / w) ** 2));
    }
  }
  const base = mixHex(g, "#5f7d55", 0.12);
  const grad = ctx.createLinearGradient(0, backBy - 6 * U, 0, groundY);
  grad.addColorStop(0, mixHex(base, "#ffffff", 0.12)); grad.addColorStop(1, mixHex(base, "#2f4a2a", 0.18));
  ctx.beginPath(); ctx.moveTo(-step, groundY);
  for (let k = 0; k < n; k++) ctx.lineTo((k - 1) * step, tops[k]);
  ctx.lineTo(W + step, groundY); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.beginPath();                                       // 丘の縁を明るく
  for (let k = 0; k < n; k++) (k ? ctx.lineTo : ctx.moveTo).call(ctx, (k - 1) * step, tops[k] + 0.5 * U);
  ctx.strokeStyle = mixHex(base, "#ffffff", 0.3); ctx.lineWidth = 1.2 * U; ctx.stroke();
  ctx.strokeStyle = base; ctx.lineWidth = 1 * U;        // 縁の草の葉
  ctx.beginPath();
  const gap = 3 * U;                                     // 森の座標に固定（流してもちらつかない）
  for (let gx = Math.floor(pan / gap); gx * gap - pan < W; gx++) {
    const r = rng(gx + 7771);
    if (r() > 0.3) continue;
    const x = gx * gap - pan, k = Math.min(n - 1, Math.max(0, Math.round(x / step) + 1)), h = (1 + r() * 2.5) * U;
    ctx.moveTo(x, tops[k] + U); ctx.lineTo(x + (r() - 0.5) * 2 * U, tops[k] - h);
  }
  ctx.stroke();
}

function drawCloseupBack(F, i, W, H, U, groundY, worldW, pan, g, doy, geo, LF) {
  const sky = ctx.createLinearGradient(0, 0, 0, groundY);
  sky.addColorStop(0, "#a8d6ef"); sky.addColorStop(1, "#e8f5ec");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

  // 遠景のぼんやりした木立（若木になった木の数だけ。視差で少しだけ動く）
  const count = Math.min(60, 4 + establishedCounts(F)[i] * 3);
  let haze = mixHex(g, "#9fb8c4", 0.55);
  const snow = snowAmount(doy);
  if (snow > 0) haze = mixHex(haze, "#dfe7ea", snow * 0.4);
  ctx.fillStyle = haze;
  const span = W + 80 * U;
  for (let k = 0; k < count; k++) {
    const r = rng(k * 131 + 7), h = (60 + r() * 90) * U;
    const x = ((((r() * worldW * 1.2 - pan * 0.3) % span) + span) % span) - 40 * U;
    disc(x, groundY - h, h * 0.35); ctx.fillRect(x - 3 * U, groundY - h, 6 * U, h);
  }
  return [];
}

// 寄りの構図をゆっくり流す。輪の森（wrap）なら同じ向きに流れ続け、
// そうでなければ左右に往復する（端では減速して数秒止まる）。
//   const sc = ForestRender.autoScroller();  pan = sc.step(pan, dt, panRange, U, wrap);  sc.pause(秒)
function autoScroller({ speed = 7, hold = 5 } = {}) {
  let dir = 1, wait = 0, until = 0;
  return {
    pause(sec) { until = Math.max(until, performance.now() + sec * 1000); },
    step(pan, dt, range, U, wrap = false) {
      if (performance.now() < until) return pan;
      if (wrap) return pan + speed * U * dt;
      if (range <= 0) return pan;
      if (wait > 0) { wait -= dt; return pan; }
      const edge = dir > 0 ? range - pan : pan;               // 端に近づくほどゆっくり
      pan += dir * speed * U * dt * Math.max(0.15, Math.min(1, edge / (40 * U)));
      if (pan >= range) { pan = range; dir = -1; wait = hold; }
      else if (pan <= 0) { pan = 0; dir = 1; wait = hold; }
      return pan;
    },
  };
}

// 一定のコマ数で frame(秒) を呼び続ける。窓が隠れている間は止まる。
//   const a = ForestRender.animate(t => ..., { fps: 24 });  a.set(false) で止める
function animate(frame, { fps = 24 } = {}) {
  let on = true, last = -1e9, raf = 0;
  const t0 = performance.now();
  const tick = (now) => {
    raf = 0;
    if (!on || document.hidden) return;
    if (now - last >= 1000 / fps - 3) { last = now; frame((now - t0) / 1000); }
    raf = requestAnimationFrame(tick);
  };
  const start = () => { if (!raf && on && !document.hidden) raf = requestAnimationFrame(tick); };
  document.addEventListener("visibilitychange", start);
  start();
  return { set(v) { on = !!v; start(); }, get on() { return on; } };
}

function hitTest(hits, mx, my) {
  for (let k = hits.length - 1; k >= 0; k--) {
    const [x0, y0, x1, y1] = hits[k].box;
    if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1) return hits[k];
  }
  return null;
}

function tooltipHTML(hit, F, i, compact = false) {
  if (hit.life) return window.ForestLife.tooltip(hit, F, compact);
  const { o, t } = hit, today = F.dates[i], idle = daysBetween(o.last, today);
  const lastTxt = idle > 0 ? `${idle}日前` : "今日";
  if (compact) return `<b>${t.title}</b><br>${STAGE_JA[o.stage]}・${o.hours.toFixed(0)}h・${lastTxt}`;
  const lines = [
    `<b>${t.title}</b>${t.gen > 1 ? ` <span class="muted">第${t.gen}世代</span>` : ""}`,
    `${STAGE_JA[o.stage]}　<span class="muted">${SPECIES_JA[t.species]}${t.auto ? "（自動割り当て）" : ""}</span>`,
    `累計 ${o.hours.toFixed(1)} 時間${o.days ? ` / ${o.days} 日` : ""}`,
    `最終プレイ ${o.last}（${lastTxt}）`,
  ];
  if (t.first) lines.push(`初プレイ ${t.first}`);
  if (t.imported) lines.push(`<span class="muted">Steam の記録から（${t.imported.slice(0, 10)} に取り込み）</span>`);
  if (t.established && t.established <= today && !t.imported) lines.push(`若木になった日 ${t.established}（${t.reason}）`);
  if (t.inherited) lines.push(`<span class="muted">累計には前の世代までの ${t.inherited.toFixed(0)} 時間を含む</span>`);
  if (t.renew_of) {
    const g = F.trees[t.renew_of].gen, log = t.renew_kind === "fallen";
    lines.push(`🍂 第${g}世代の${log ? "倒木" : "立ち枯れ"}から芽吹いた（${log ? "倒木" : "萌芽"}更新）`);
    if (o.grow != null && o.grow < o.hours && ["sapling", "tree"].includes(o.stage)) lines.push(`<span class="muted">更新で成長が早まっている（いまの大きさは ${o.grow.toFixed(0)} 時間ぶん）</span>`);
  } else if (t.nursery_of) lines.push(`🍂 ${F.trees[t.nursery_of].title} の倒木から生えた`);
  if (t.nursery_child && o.stage === "fallen" && F.trees[t.nursery_child].established <= today && t.nursery_child !== t.renewed_by)
    lines.push(`🌱 ${F.trees[t.nursery_child].title} の苗床になっている`);
  if (t.renewed_by && F.trees[t.renewed_by].established <= today)
    lines.push(`🌱 ここから第${F.trees[t.renewed_by].gen}世代が芽吹いた`);
  return lines.join("<br>");
}

// 構図の試作（concepts.html）などで部品だけ使うためのもの
const parts = {
  setCtx(c) { ctx = c; }, swayShear, withSway, phaseOf,
  drawTree, drawLog, drawDead, drawGrass, drawUnderstory, shadow, disc, trunk, treeH, logThickness,
  hashStr, rng, lerp, mixHex, lerpHue, hsl, groundColor, dayOfYear, autumnAmount, snowAmount, establishedCounts,
  closeupLayout, leafColor, springAmount,   // ドット絵の寄りの森（forest-pixel.js）が同じ並び・色を使う
};

// ---------- 出来事の分類（一覧の絞り込み用） ----------
const EVENT_GROUPS = [
  { key: "forest", label: "森", color: "#6a9a4a" },
  { key: "life", label: "生き物", color: "#c08a3a" },
  { key: "interact", label: "関わり", color: "#c0563a" },
  { key: "note", label: "観察メモ", color: "#7a8aa0" },
  { key: "season", label: "季節", color: "#4a8ab0" },
  { key: "milestone", label: "節目", color: "#a07ac0" },
  { key: "achievement", label: "実績", color: "#c0a030" },
];
const LIFE_TYPES = new Set(["settle", "leave", "sighting", "trace", "identify", "bloom", "thrive"]);
function eventGroup(e) {
  if (e.type === "interact" || e.type === "note" || e.type === "season" || e.type === "milestone" ||
      e.type === "achievement") return e.type;
  return LIFE_TYPES.has(e.type) ? "life" : "forest";
}

// 出来事の目立たせ方（今日の出来事の目玉・小窓の通知の1行に、重いものから使う）。珍しい種ほど少し重く
const EVENT_WEIGHT = {
  achievement: 90, sighting: 80, identify: 75, nursery: 72, settle: 70, milestone: 65, import: 62, establish: 60, grow: 58,
  fallen: 55, dead: 54, decay: 52, season: 45, decline: 40, recover: 40, thrive: 35, bloom: 35, interact: 30, trace: 28,
  leave: 25, sprout: 20, note: 15, grass_gone: 10,
};
function eventWeight(e, F) {
  const sp = F && F.life && F.life.species[e.id];
  return (EVENT_WEIGHT[e.type] ?? 20) + (e.type === "interact" && e.first ? 22 : 0) + (sp ? (sp.rarity || 1) * 3 : 0);
}
// その日の出来事（重い順）
function eventsOfDay(F, i) {
  const list = (F.events || []).filter(e => e.i === i);
  return list.sort((a, b) => eventWeight(b, F) - eventWeight(a, F));
}

window.ForestRender = { draw, drawCloseup, closeupPanRange, animate, autoScroller, hitTest, tooltipHTML, STAGE_JA, SPECIES_JA, SEASON_JA, parseDate, parts,
                        EVENT_GROUPS, eventGroup, eventWeight, eventsOfDay };
})();
