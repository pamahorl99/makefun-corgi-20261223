// Corgi Astronaut Slurping Ramen in Zero Gravity
// Original illustration rendered entirely in code: a supersampled software
// rasterizer (no dependencies, no network) that writes /output/entry.png.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024, H = 1024, SS = 2;               // output size + supersample
const SW = W * SS, SH = H * SS;
const buf = new Float32Array(SW * SH * 3);      // linear-ish RGB accumulator

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
let clip = null; // optional {cx, cy, r} in output coords (porthole interior)
function px(x, y, c, a = 1) {
  x |= 0; y |= 0;
  if (x < 0 || y < 0 || x >= SW || y >= SH) return;
  if (clip) {
    const dx = x / SS - clip.cx, dy = y / SS - clip.cy;
    if (dx * dx + dy * dy > clip.r * clip.r) return;
  }
  const i = (y * SW + x) * 3;
  buf[i] += (c[0] - buf[i]) * a;
  buf[i + 1] += (c[1] - buf[i + 1]) * a;
  buf[i + 2] += (c[2] - buf[i + 2]) * a;
}
const S = (v) => v * SS;
// deterministic pseudo-random for stars / speckles
let seed = 1234567;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

function rect(x, y, w, h, c, a = 1) {
  for (let j = S(y); j < S(y + h); j++)
    for (let i = S(x); i < S(x + w); i++) px(i, j, c, a);
}
function ellipse(cx, cy, rx, ry, c, a = 1, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot), R = Math.max(rx, ry);
  for (let j = S(cy - R); j < S(cy + R); j++)
    for (let i = S(cx - R); i < S(cx + R); i++) {
      const dx = i / SS - cx, dy = j / SS - cy;
      const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
      if (u * u + v * v <= 1) px(i, j, c, a);
    }
}
const circle = (cx, cy, r, c, a = 1) => ellipse(cx, cy, r, r, c, a);
function ring(cx, cy, r, wdt, c, a = 1, a0 = 0, a1 = Math.PI * 2) {
  const R = r + wdt;
  for (let j = S(cy - R); j < S(cy + R); j++)
    for (let i = S(cx - R); i < S(cx + R); i++) {
      const dx = i / SS - cx, dy = j / SS - cy, d = Math.hypot(dx, dy);
      if (Math.abs(d - r) > wdt / 2) continue;
      let ang = Math.atan2(dy, dx); if (ang < 0) ang += Math.PI * 2;
      let s = a0, e = a1;
      if (e - s < Math.PI * 2 && !((ang >= s && ang <= e) || (ang + Math.PI * 2 >= s && ang + Math.PI * 2 <= e))) continue;
      px(i, j, c, a);
    }
}
function poly(pts, c, a = 1) {
  let minY = 1e9, maxY = -1e9;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  for (let j = S(minY); j < S(maxY); j++) {
    const y = j / SS, xs = [];
    for (let k = 0; k < pts.length; k++) {
      const [x1, y1] = pts[k], [x2, y2] = pts[(k + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y))
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let i = S(xs[k]); i < S(xs[k + 1]); i++) px(i, j, c, a);
  }
}
function line(x1, y1, x2, y2, wdt, c, a = 1) {
  const r = wdt / 2, minX = Math.min(x1, x2) - r, maxX = Math.max(x1, x2) + r;
  const minY = Math.min(y1, y2) - r, maxY = Math.max(y1, y2) + r;
  const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
  for (let j = S(minY); j < S(maxY); j++)
    for (let i = S(minX); i < S(maxX); i++) {
      const x = i / SS, y = j / SS;
      let t = ((x - x1) * dx + (y - y1) * dy) / L2; t = Math.max(0, Math.min(1, t));
      if (Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= r) px(i, j, c, a);
    }
}
// quadratic bezier stroke; taper shrinks width toward the end
function curve(p0, p1, p2, wdt, c, a = 1, taper = 0) {
  const steps = 90;
  let prev = p0;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps, u = 1 - t;
    const p = [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
               u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
    line(prev[0], prev[1], p[0], p[1], wdt * (1 - taper * t), c, a);
    prev = p;
  }
}
function rrect(x, y, w, h, r, c, a = 1) {
  for (let j = S(y); j < S(y + h); j++)
    for (let i = S(x); i < S(x + w); i++) {
      const pxv = i / SS, pyv = j / SS;
      const qx = Math.max(x + r - pxv, pxv - (x + w - r), 0);
      const qy = Math.max(y + r - pyv, pyv - (y + h - r), 0);
      if (qx * qx + qy * qy <= r * r) px(i, j, c, a);
    }
}
function sparkle(cx, cy, r, c, a = 1) {
  poly([[cx, cy - r], [cx + r * 0.22, cy - r * 0.22], [cx + r, cy],
        [cx + r * 0.22, cy + r * 0.22], [cx, cy + r],
        [cx - r * 0.22, cy + r * 0.22], [cx - r, cy],
        [cx - r * 0.22, cy - r * 0.22]], c, a);
}
// tiny 5x7 bitmap font (only the glyphs this picture needs)
const FONT = {
  A: ["01110","10001","10001","11111","10001","10001","10001"],
  E: ["11111","10000","10000","11110","10000","10000","11111"],
  G: ["01110","10001","10000","10111","10001","10001","01111"],
  L: ["10000","10000","10000","10000","10000","10000","11111"],
  M: ["10001","11011","10101","10101","10001","10001","10001"],
  N: ["10001","11001","10101","10011","10001","10001","10001"],
  O: ["01110","10001","10001","10001","10001","10001","01110"],
  P: ["11110","10001","10001","11110","10000","10000","10000"],
  R: ["11110","10001","10001","11110","10100","10010","10001"],
  S: ["01111","10000","10000","01110","00001","00001","11110"],
  U: ["10001","10001","10001","10001","10001","10001","01110"],
  Z: ["11111","00001","00010","00100","01000","10000","11111"],
  "-": ["00000","00000","00000","01110","00000","00000","00000"],
  "~": ["00000","00000","01001","10110","00000","00000","00000"],
  " ": ["00000","00000","00000","00000","00000","00000","00000"],
};
function text(str, cx, y, scale, c, a = 1) {
  const wdt = str.length * 6 * scale - scale;
  let x = cx - wdt / 2;
  for (const ch of str) {
    const g = FONT[ch] || FONT[" "];
    for (let r = 0; r < 7; r++)
      for (let col = 0; col < 5; col++)
        if (g[r][col] === "1") rect(x + col * scale, y + r * scale, scale, scale, c, a);
    x += 6 * scale;
  }
}

// ---------------------------------------------------------------- palette
const C = {
  wallTop: rgb("#2b3d5c"), wallBot: rgb("#131e30"), panel: rgb("#3a4f73"),
  metal: rgb("#8fa3bd"), metalD: rgb("#54677f"), metalL: rgb("#c7d4e6"),
  space: rgb("#050a18"), star: rgb("#ffffff"),
  earth: rgb("#2f7fd0"), earthD: rgb("#1c4f96"), land: rgb("#43b06a"),
  landD: rgb("#2e8a4e"), cloud: rgb("#ffffff"), atmo: rgb("#7fd0ff"),
  suit: rgb("#f4f6fa"), suitSh: rgb("#c9d3e2"), suitD: rgb("#93a5bc"),
  orange: rgb("#e8833a"), orangeD: rgb("#c4641f"), cream: rgb("#fff3e0"),
  pink: rgb("#f7a8b8"), blush: rgb("#f49a8a"), ink: rgb("#2a1c14"),
  red: rgb("#d93a2b"), redD: rgb("#a8231a"), gold: rgb("#f2b63c"),
  noodle: rgb("#ffd873"), noodleD: rgb("#e8a93c"), broth: rgb("#b45a1e"),
  teal: rgb("#2bb3a3"), glass: rgb("#bfe6ff"),
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------------------------------------------------------------- cabin wall
for (let j = 0; j < SH; j++) {
  const c = mix(C.wallTop, C.wallBot, j / SH);
  for (let i = 0; i < SW; i++) px(i, j, c);
}
// warm cabin glow, top-left
for (let r = 560; r > 0; r -= 8) circle(120, 40, r, rgb("#ffd9a0"), 0.012);
// wall panels + rivets
for (const x of [70, 300, 940]) line(x, 0, x, 1024, 3, C.panel, 0.55);
line(0, 880, 1024, 880, 3, C.panel, 0.55);
for (let k = 0; k < 26; k++) {
  const x = 36 + (k % 13) * 80, y = k < 13 ? 34 : 990;
  circle(x, y, 5, C.metalD); circle(x - 1.5, y - 1.5, 2, C.metalL);
}
// little control panel, lower left
rrect(48, 712, 190, 132, 16, rgb("#1b2940"));
rrect(48, 712, 190, 132, 16, C.panel, 0.25);
const dotCols = [C.teal, C.gold, C.red, C.teal, C.gold, rgb("#7fd0ff")];
dotCols.forEach((c, k) => {
  const x = 84 + (k % 3) * 52, y = 748 + Math.floor(k / 3) * 48;
  circle(x, y, 13, c, 0.25); circle(x, y, 8, c); circle(x - 3, y - 3, 2.5, C.star, 0.9);
});
text("ZERO-G", 116, 884, 3, C.metalL, 0.85);

// ---------------------------------------------------------------- porthole + Earth
const PX = 668, PY = 348, PR = 292;
circle(PX, PY, PR + 34, C.metalD);                    // frame shadow side
circle(PX - 6, PY - 8, PR + 30, C.metal);
circle(PX - 6, PY - 8, PR + 12, C.metalL);
circle(PX, PY, PR, C.space);
clip = { cx: PX, cy: PY, r: PR };
// stars inside the window
for (let k = 0; k < 260; k++) {
  const ang = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * (PR - 8);
  const x = PX + Math.cos(ang) * d, y = PY + Math.sin(ang) * d;
  circle(x, y, 0.8 + rnd() * 1.9, C.star, 0.35 + rnd() * 0.65);
}
sparkle(PX + 178, PY - 196, 15, C.star, 0.95);
sparkle(PX - 205, PY - 120, 10, C.star, 0.8);
// small moon
circle(PX + 196, PY - 158, 30, rgb("#e8ecf2"));
circle(PX + 186, PY - 166, 6, rgb("#c3cad6")); circle(PX + 206, PY - 146, 4.5, rgb("#c3cad6"));
circle(PX + 208, PY - 168, 26, C.space, 0.28);
// Earth: big curved limb filling the lower window
const EX = PX - 30, EY = PY + 470, ER = 430;
circle(EX, EY, ER + 16, C.atmo, 0.35);
circle(EX, EY, ER + 7, C.atmo, 0.55);
circle(EX, EY, ER, C.earth);
ellipse(EX - 120, EY - 300, 190, 90, mix(C.earth, C.atmo, 0.45), 0.8, -0.25); // sunlit sheen
// continents (clipped by re-drawing space outside window later via frame ring trick:
// draw land, then repaint outside-porthole with wall is complex — instead keep
// every blob inside the porthole radius by construction)
const land = (x, y, rx, ry, rot) => {
  ellipse(x, y, rx, ry, C.landD, 1, rot);
  ellipse(x - rx * 0.12, y - ry * 0.18, rx * 0.85, ry * 0.8, C.land, 1, rot);
};
land(PX - 150, PY + 168, 92, 44, -0.35);
land(PX - 196, PY + 140, 52, 30, 0.4);
land(PX - 104, PY + 196, 56, 30, 0.2);
land(PX - 66, PY + 232, 66, 34, 0.3);
land(PX + 118, PY + 196, 84, 40, 0.2);
land(PX + 176, PY + 168, 52, 28, -0.4);
land(PX + 196, PY + 118, 44, 24, -0.5);
land(PX - 226, PY + 104, 40, 22, 0.45);
ellipse(EX, EY + 120, ER - 60, ER - 160, C.earthD, 0.35); // ocean depth shading
// cloud swirls
const cloud = (x, y, rx, ry, rot) => ellipse(x, y, rx, ry, C.cloud, 0.72, rot);
cloud(PX - 120, PY + 126, 84, 13, -0.18); cloud(PX + 60, PY + 160, 96, 14, 0.12);
cloud(PX - 190, PY + 208, 64, 11, 0.25);  cloud(PX + 190, PY + 238, 72, 12, -0.1);
cloud(PX + 10, PY + 92, 58, 10, -0.3);    cloud(PX - 40, PY + 262, 92, 12, 0.05);
cloud(PX + 150, PY + 116, 52, 9, 0.2);    cloud(PX - 230, PY + 160, 48, 9, -0.2);
// tiny satellite drifting past
line(PX - 238, PY - 196, PX - 196, PY - 178, 5, C.metalL);
rrect(PX - 252, PY - 214, 34, 20, 4, rgb("#3f6fb5"));
rrect(PX - 196, PY - 192, 34, 20, 4, rgb("#3f6fb5"));
rrect(PX - 226, PY - 204, 22, 24, 5, C.metalL);
circle(PX - 215, PY - 192, 4, C.red);
clip = null;
// porthole frame bolts + inner rim light
ring(PX, PY, PR + 4, 9, C.metalD);
ring(PX, PY, PR - 3, 4, C.atmo, 0.5);
for (let k = 0; k < 12; k++) {
  const ang = (k / 12) * Math.PI * 2 + 0.26;
  const x = PX + Math.cos(ang) * (PR + 20), y = PY + Math.sin(ang) * (PR + 20);
  circle(x, y, 9, C.metalD); circle(x - 2.5, y - 2.5, 3.5, C.metalL);
}

// ---------------------------------------------------------------- corgi astronaut
// soft shadow blob behind the floater
ellipse(410, 660, 250, 300, rgb("#0a1220"), 0.35, -0.2);
// backpack / life-support unit peeking out on the left
rrect(150, 470, 120, 230, 34, C.suitSh);
rrect(150, 470, 120, 230, 34, C.suitD, 0.25);
circle(196, 530, 24, C.teal); circle(196, 530, 15, rgb("#e6fffa"));
circle(196, 606, 24, C.gold); circle(196, 606, 15, rgb("#fff6dd"));
line(238, 486, 300, 420, 13, C.suitD);                 // hose up to helmet
line(238, 486, 300, 420, 7, C.metalL);
// stubby legs + boots, kicked happily in zero-g
ellipse(300, 806, 62, 96, C.suitSh, 1, 0.5);
ellipse(492, 822, 62, 96, C.suitSh, 1, -0.55);
ellipse(238, 882, 66, 38, C.orange, 1, 0.45);          // boots
ellipse(238, 882, 66, 38, C.orangeD, 0.35, 0.45);
ellipse(566, 890, 66, 38, C.orange, 1, -0.5);
ellipse(566, 890, 66, 38, C.orangeD, 0.35, -0.5);
ellipse(226, 868, 40, 18, rgb("#ffb066"), 0.9, 0.45);
ellipse(552, 876, 40, 18, rgb("#ffb066"), 0.9, -0.5);
// tail nub wagging out of a suit flap
ellipse(212, 716, 44, 34, C.orange, 1, -0.6);
ellipse(196, 706, 24, 18, C.cream, 1, -0.6);
// torso: round little suit, tilted
ellipse(398, 648, 196, 178, C.suitSh, 1, -0.14);
ellipse(388, 632, 188, 170, C.suit, 1, -0.14);
ellipse(330, 560, 110, 74, C.star, 0.85, -0.4);        // top light
ellipse(398, 716, 128, 92, rgb("#eef2f8"), 1, -0.1);  // belly patch
ring(398, 716, 108, 5, C.suitSh, 0.8);
// chest control pack
rrect(436, 578, 112, 92, 18, rgb("#33455f"));
rrect(442, 584, 100, 80, 14, rgb("#43597a"));
circle(470, 610, 12, C.red); circle(502, 610, 12, C.teal); circle(532, 610, 10, C.gold);
circle(470, 610, 4.5, C.star, 0.85); circle(502, 610, 4.5, C.star, 0.85);
rrect(458, 634, 70, 11, 6, C.gold);
rrect(458, 651, 46, 9, 4, C.metalL);
// mission patch: tiny ramen bowl badge
circle(312, 652, 32, C.red); circle(312, 652, 26, rgb("#fff6e8"));
poly([[295, 648], [329, 648], [322, 665], [302, 665]], C.red);
ellipse(312, 648, 17, 5, C.noodle);
line(318, 646, 331, 631, 4, C.ink); line(324, 646, 337, 633, 4, C.ink);
// belt
curve([238, 742], [398, 796], [560, 730], 26, C.orange);
curve([238, 742], [398, 796], [560, 730], 10, rgb("#ffb066"));
rrect(372, 748, 52, 36, 8, C.gold); rrect(384, 757, 28, 18, 5, rgb("#a8741a"));

// left arm reaching out, paw open toward a floating droplet
curve([262, 600], [176, 640], [150, 724], 74, C.suitSh);
curve([262, 596], [182, 632], [156, 712], 62, C.suit);
ellipse(146, 740, 40, 36, C.cream, 1, 0.4);            // paw
circle(118, 716, 13, C.cream); circle(140, 706, 13, C.cream); circle(164, 712, 12, C.cream);
circle(146, 742, 12, C.pink, 0.85);                   // paw pad

// ---- head inside the helmet bubble
const HX = 392, HY = 372;
// ears (tall corgi triangles) poking up inside the bubble
poly([[292, 322], [268, 168], [356, 252]], C.orangeD);
poly([[300, 306], [284, 196], [344, 254]], C.orange);
poly([[302, 292], [294, 220], [330, 256]], C.pink);
poly([[492, 322], [516, 168], [428, 252]], C.orangeD);
poly([[484, 306], [500, 196], [440, 254]], C.orange);
poly([[482, 292], [490, 220], [454, 256]], C.pink);
// face
ellipse(HX, HY + 18, 152, 136, C.orangeD);
ellipse(HX - 4, HY + 10, 148, 132, C.orange);
ellipse(HX - 44, HY - 52, 84, 52, rgb("#f49a4e"), 0.9, -0.35);   // forehead light
// white blaze + muzzle
ellipse(HX, HY + 66, 92, 76, C.cream);
poly([[HX - 30, HY - 96], [HX + 30, HY - 96], [HX + 52, HY + 40], [HX - 52, HY + 40]], C.cream, 0.95);
ellipse(HX, HY + 66, 92, 76, C.cream);
ellipse(HX - 96, HY + 44, 46, 40, C.cream, 0.9);       // cheeks
ellipse(HX + 96, HY + 44, 46, 40, C.cream, 0.9);
// blush
ellipse(HX - 104, HY + 58, 30, 17, C.blush, 0.75, -0.2);
ellipse(HX + 104, HY + 58, 30, 17, C.blush, 0.75, 0.2);
// eyes: big, shiny, glancing right toward the noodles
for (const ex of [HX - 62, HX + 62]) {
  ellipse(ex, HY - 6, 27, 33, C.ink);
  ellipse(ex + 7, HY + 2, 17, 22, rgb("#4a2c18"));
  circle(ex + 9, HY - 14, 9, C.star);
  circle(ex - 6, HY + 12, 4.5, C.star, 0.9);
}
// raised happy brows
curve([HX - 92, HY - 58], [HX - 62, HY - 76], [HX - 32, HY - 60], 9, C.orangeD);
curve([HX + 32, HY - 60], [HX + 62, HY - 76], [HX + 92, HY - 58], 9, C.orangeD);
// nose + slurping mouth (small round "o" with tongue)
ellipse(HX, HY + 44, 30, 21, C.ink);
ellipse(HX - 9, HY + 37, 11, 6, rgb("#7a5a4a"), 0.95, -0.3);
ellipse(HX + 6, HY + 96, 27, 24, rgb("#7c2d20"));      // open mouth
ellipse(HX + 6, HY + 108, 18, 12, rgb("#f2788c"));     // tongue
ring(HX + 6, HY + 96, 27, 6, C.orangeD, 0.55);
// helmet bubble + collar ring
circle(HX, HY - 6, 218, C.glass, 0.13);
ring(HX, HY - 6, 218, 10, C.metalL, 0.95);
ring(HX, HY - 6, 210, 4, C.glass, 0.8);
curve([HX - 168, HY - 128], [HX - 196, HY - 40], [HX - 168, HY + 44], 15, C.star, 0.5);
curve([HX - 138, HY - 156], [HX - 168, HY - 96], [HX - 162, HY - 40], 8, C.star, 0.65);
sparkle(HX - 150, HY - 150, 17, C.star, 0.9);
ellipse(HX, HY + 194, 152, 34, C.metalD);              // collar
ellipse(HX, HY + 186, 152, 34, C.metal);
ellipse(HX, HY + 180, 136, 27, C.metalL);
for (let k = -2; k <= 2; k++) circle(HX + k * 62, HY + 188, 7, k === 0 ? C.red : C.metalD);

// ---------------------------------------------------------------- ramen cup
const CX = 716, CY = 706;                              // cup centre (broth surface)
// cup shadow / glow
ellipse(CX, CY + 128, 150, 40, rgb("#0a1220"), 0.4);
// cup body (tapered instant-noodle cup)
poly([[CX - 128, CY], [CX + 128, CY], [CX + 92, CY + 196], [CX - 92, CY + 196]], C.redD);
poly([[CX - 128, CY], [CX + 60, CY], [CX + 38, CY + 196], [CX - 92, CY + 196]], C.red);
poly([[CX - 128, CY], [CX - 84, CY], [CX - 62, CY + 196], [CX - 92, CY + 196]], rgb("#e85a45"));
// label band + text
poly([[CX - 118, CY + 58], [CX + 118, CY + 58], [CX + 106, CY + 128], [CX - 106, CY + 128]], rgb("#fff6e8"));
text("RAMEN", CX + 22, CY + 76, 6, C.red);
circle(CX - 88, CY + 94, 17, C.gold);                  // label mascot dot
ellipse(CX - 88, CY + 98, 10, 6, C.cream);
poly([[CX - 96, CY + 84], [CX - 92, CY + 72], [CX - 84, CY + 82]], C.orange);
poly([[CX - 80, CY + 84], [CX - 76, CY + 72], [CX - 70, CY + 82]], C.orange);
// broth surface + noodle mound
ellipse(CX, CY, 132, 40, rgb("#8a3d12"));
ellipse(CX, CY - 3, 126, 37, C.broth);
ellipse(CX - 30, CY - 12, 84, 30, C.noodleD);
ellipse(CX - 34, CY - 18, 78, 27, C.noodle);
for (let k = 0; k < 9; k++) {                          // noodle squiggles on top
  const y = CY - 34 + k * 6;
  curve([CX - 104 + (k % 3) * 14, y], [CX - 40, y - 13], [CX + 26 - (k % 2) * 18, y], 6, k % 2 ? C.noodleD : rgb("#ffe49a"));
}
// halved egg, naruto swirl, spring onions
ellipse(CX + 66, CY - 16, 34, 24, C.star, 1, -0.3);
ellipse(CX + 66, CY - 16, 17, 13, C.gold, 1, -0.3);
circle(CX + 66, CY - 16, 6, rgb("#e08a1e"));
circle(CX - 96, CY - 6, 20, C.star); ring(CX - 96, CY - 6, 11, 6, C.pink);
circle(CX - 96, CY - 6, 4, C.pink);
for (const [gx, gy] of [[-58, -30], [-16, -38], [22, -26], [44, -38], [-78, -18]])
  ring(CX + gx, CY + gy, 6, 4, rgb("#3fae5a"));

// ---------------------------------------------------------------- chopsticks + lifted noodles
// right arm reaching to the chopsticks (drawn over torso, under paw)
curve([540, 612], [620, 586], [648, 528], 72, C.suitSh);
curve([536, 604], [612, 578], [640, 524], 60, C.suit);
// lifted noodle bundle hanging from the stick tips into the cup
for (let k = 0; k < 7; k++) {
  const x0 = 648 + k * 9, sway = (k - 3) * 13;
  curve([x0, 566], [x0 + sway, 640], [CX - 44 + k * 15, CY - 26], 7,
        k % 2 ? C.noodleD : C.noodle);
}
ellipse(676, 562, 44, 24, C.noodle, 1, 0.25);          // bundle wrap on sticks
ellipse(676, 556, 38, 18, rgb("#ffe49a"), 1, 0.25);
// the heroic strand: from the bundle, through the helmet noodle-port, to the mouth
curve([664, 548], [560, 470], [HX + 214, HY + 88], 8, C.noodleD);
curve([664, 544], [560, 464], [HX + 214, HY + 84], 5, C.noodle);
curve([HX + 214, HY + 86], [HX + 112, HY + 128], [HX + 14, HY + 94], 8, C.noodleD);
curve([HX + 214, HY + 82], [HX + 112, HY + 122], [HX + 14, HY + 90], 5, C.noodle);
// noodle-port ring on the helmet where the strand sneaks in
circle(HX + 214, HY + 86, 21, C.gold);
circle(HX + 214, HY + 86, 13, rgb("#a8741a"));
circle(HX + 214, HY + 86, 8, C.noodle);
// chopsticks (over the bundle, under the paw)
line(742, 452, 660, 572, 11, rgb("#8a5a2b"));
line(742, 452, 660, 572, 5, rgb("#c98d4b"));
line(706, 438, 646, 560, 11, rgb("#7a4c22"));
line(706, 438, 646, 560, 5, rgb("#b57e3e"));
// paw gripping the sticks
ellipse(656, 512, 42, 38, C.cream, 1, -0.5);
circle(628, 486, 14, C.cream); circle(652, 476, 14, C.cream); circle(678, 484, 13, C.cream);
circle(656, 516, 12, C.pink, 0.85);
text("SLURP~", 672, 334, 5, rgb("#1b2940"), 0.9);
text("SLURP~", 670, 331, 5, rgb("#ffe49a"), 0.98);

// ---------------------------------------------------------------- zero-g floaters
// broth droplets orbiting as glossy orbs
const droplet = (x, y, r, c) => {
  circle(x, y, r, c, 0.92); circle(x - r * 0.35, y - r * 0.35, r * 0.32, C.star, 0.95);
};
droplet(596, 642, 15, C.broth); droplet(560, 700, 10, C.gold);
droplet(884, 612, 13, C.broth); droplet(918, 692, 9, C.gold);
droplet(806, 560, 10, rgb("#e08a1e")); droplet(132, 660, 12, rgb("#7fd0ff"));
droplet(96, 596, 8, rgb("#7fd0ff")); droplet(864, 806, 11, C.broth);
// a stray noodle loop drifting away, with a pea
ring(934, 436, 30, 8, C.noodle); ring(934, 436, 17, 6, C.noodleD, 0.9);
circle(934, 436, 8, rgb("#3fae5a")); circle(931, 433, 2.5, C.star, 0.9);
// floating spoon
curve([120, 300], [96, 360], [104, 416], 10, C.metal);
ellipse(126, 282, 26, 34, C.metalL, 1, 0.4);
ellipse(126, 282, 17, 25, C.metal, 1, 0.4);
// sparkles + tiny hearts of joy
sparkle(238, 120, 16, rgb("#ffe49a")); sparkle(918, 150, 13, C.star, 0.9);
sparkle(120, 500, 12, rgb("#ffe49a"), 0.9); sparkle(950, 880, 15, rgb("#ffe49a"), 0.85);
const heart = (x, y, s, c) => {
  circle(x - s * 0.42, y, s * 0.52, c); circle(x + s * 0.42, y, s * 0.52, c);
  poly([[x - s * 0.9, y + s * 0.18], [x + s * 0.9, y + s * 0.18], [x, y + s * 1.25]], c);
};
heart(548, 286, 18, C.pink); heart(592, 230, 12, rgb("#f2788c"));
// vignette
for (let r = 780; r > 560; r -= 10) ring(512, 512, r, 12, rgb("#050a18"), 0.05);

// ---------------------------------------------------------------- PNG out
function crc32(bytes) {
  let table = crc32.t;
  if (!table) {
    table = crc32.t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  const row = y * (1 + W * 3);
  raw[row] = 0;
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++)
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * SW + x * SS + dx) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    const o = row + 1 + x * 3, n = SS * SS;
    raw[o] = Math.max(0, Math.min(255, Math.round(r / n)));
    raw[o + 1] = Math.max(0, Math.min(255, Math.round(g / n)));
    raw[o + 2] = Math.max(0, Math.min(255, Math.round(b / n)));
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outPath = process.env.OUTPUT || "/output/entry.png";
try {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, png);
  console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${H})`);
} catch {
  mkdirSync("output", { recursive: true });
  writeFileSync("output/entry.png", png);
  console.log(`wrote output/entry.png (${png.length} bytes, ${W}x${H})`);
}
