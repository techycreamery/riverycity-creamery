// The home page's seasonal pictures, drawn from the real scoop photos.
// Open index.html#name in a browser, or run render.sh to remake the JPGs.
const DIR = '../../client/src/assets/scoops/';
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const R = (a, b) => a + rnd() * (b - a);
let out = [];
let defs = '';
const add = (s) => out.push(s);
// A piece the website moves (client/src/components/BannerMotion.jsx). layers.sh draws
// the scene without some pieces, or one piece alone: #name?without=a,b or #name?only=a
let show = {}; let kept = [];
const part = (name, fn) => { const from = out.length; fn(); if (show.only === name) kept.push(...out.slice(from)); if (show.without?.includes(name)) out.length = from; };
const rad = (d) => (d * Math.PI) / 180;
const scoop = (n, x, y, d, rot = 0) => add(`<image href="${DIR}${n}_scoop.png" x="${x - d / 2}" y="${y - d / 2}" width="${d}" height="${d}" transform="rotate(${rot} ${x} ${y})" filter="url(#drop)"/>`);
const path = (d, fill, extra = '') => add(`<path d="${d}" fill="${fill}" ${extra}/>`);
const circle = (x, y, r, fill, extra = '') => add(`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`);
const group = (attrs, fn) => { add(`<g ${attrs}>`); fn(); add('</g>'); };
const HEART = 'M0 30C-6 24-34 6-34-14C-34-28-24-36-14-36C-6-36-2-31 0-26C2-31 6-36 14-36C24-36 34-28 34-14C34 6 6 24 0 30Z';
const star = (x, y, r, inner = 0.45, rot = 0, points = 5) => `M${[...Array(points * 2)].map((_, i) => { const a = rad(rot + (i * 180) / points); const q = i % 2 ? r * inner : r; return `${x + Math.sin(a) * q} ${y - Math.cos(a) * q}`; }).join('L')}Z`;
const dots = (n, fill, lo = 1, hi = 3) => { for (let i = 0; i < n; i += 1) circle(R(0, 1400), R(0, 1400), R(lo, hi), fill, `opacity="${R(0.3, 0.8)}"`); };
const bg = (a, b) => { defs = `<radialGradient id="bg"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`; };
const sky = (...stops) => { defs = `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`; };
const burst = (x, y, r, c, c2, n = 20) => { for (let k = 0; k < n; k += 1) { const a = (k / n) * Math.PI * 2; const l = k % 2 ? 1 : 0.72; const dx = Math.cos(a); const dy = Math.sin(a); add(`<line x1="${x + dx * r * 0.24}" y1="${y + dy * r * 0.24}" x2="${x + dx * r * l}" y2="${y + dy * r * l}" stroke="${k % 2 ? c : c2}" stroke-width="${r * 0.032}" stroke-linecap="round"/>`); circle(x + dx * r * (l + 0.13), y + dy * r * (l + 0.13), r * 0.034, k % 2 ? c2 : c); } };
const cone = (x, y, w, h) => { // waffle cone, top centre at x,y
  defs += '<pattern id="waffle" width="46" height="46" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><rect width="46" height="46" fill="#dc9d52"/><path d="M0 0H46M0 0V46" stroke="#b27331" stroke-width="7"/></pattern>';
  path(`M${x - w / 2} ${y}L${x} ${y + h}L${x + w / 2} ${y}Z`, 'url(#waffle)', 'filter="url(#drop)" stroke="#b27331" stroke-width="6" stroke-linejoin="round"');
};

const scenes = {
  st_patricks_shamrock() {
    bg('#2f9a5b', '#0f5c33');
    dots(80, '#d9f5c8');
    const mini = (x, y, s, rot, c) => group(`transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" opacity=".55"`, () => { [0, 120, 240].forEach((a) => path(HEART, c, `transform="rotate(${a}) translate(0 -32)"`)); path('M-3 0Q2 40 16 62L24 56Q8 36 5 0Z', c); });
    [[120, 170, 1.3, -15], [1270, 190, 1.5, 18], [95, 760, 1, 12], [1310, 800, 1.1, -10], [190, 1240, 1.4, 20], [1230, 1230, 1.5, -20], [700, 70, 0.8, 8], [430, 1310, 0.8, -12], [980, 1320, 0.8, 14]].forEach(([x, y, s, r]) => mini(x, y, s, r, '#5fc27f'));
    for (let i = 0; i < 26; i += 1) { const x = R(20, 1380); const y = R(20, 1380); if (Math.hypot(x - 700, y - 660) > 590) { circle(x, y, 23, '#d99a2b'); circle(x, y, 17, '#f7cf63'); } }
    path('M668 700C690 930 760 1120 880 1260L952 1210C830 1080 760 900 742 700Z', '#bfe8a8', 'filter="url(#drop)"');
    const C = [700, 675];
    [0, 120, 240].forEach((a) => path(HEART, '#e9f9d9', `filter="url(#paper)" transform="translate(${C[0]} ${C[1]}) rotate(${a}) translate(0 -272) scale(8.7)"`));
    const f = [['matcha', 'pistachio', 'mint_chocolate_chip', 'key_lime_pie'], ['cotton_candy', 'matcha', 'cardamom', 'mint_chocolate_chip'], ['pistachio', 'cotton_candy', 'matcha', 'mango_lime']];
    [0, 120, 240].forEach((a, i) => [[-140, 385], [140, 385], [0, 285], [0, 150]].forEach(([u, v], k) => { const t = rad(a); if (k < 3) scoop(f[i][k], C[0] + Math.cos(t) * u + Math.sin(t) * v, C[1] + Math.sin(t) * u - Math.cos(t) * v, 232, R(-14, 14)); }));
    scoop('french_vanilla', C[0], C[1], 235);
  },
  winter_snowman() {
    sky([0, '#5d9cc4'], [0.55, '#b5d9ea'], [1, '#e6f3f8']);
    path('M-20 830L190 560L330 700L560 420L760 660L930 480L1160 720L1290 590L1420 740V1100H-20Z', '#7fa9c6'); path('M190 560L128 640L176 628L206 668L240 610ZM560 420L462 540L520 522L566 580L610 524L664 545ZM930 480L862 556L908 548L944 590L978 540L1006 560ZM1290 590L1240 638L1280 632L1310 660L1336 635Z', '#f6fbfd');
    const pine = (x, y, s) => group(`transform="translate(${x} ${y}) scale(${s})" filter="url(#soft)"`, () => { add('<rect x="-14" y="-10" width="28" height="60" fill="#7a4b2a"/>'); [[0, 130, 150], [-85, 108, 130], [-160, 82, 115]].forEach(([dy, w, h]) => { path(`M0 ${dy - h}L${w} ${dy}Q0 ${dy + 26} ${-w} ${dy}Z`, '#2c6e63'); path(`M0 ${dy - h}L${w * 0.52} ${dy - h * 0.48}Q${w * 0.28} ${dy - h * 0.3} ${w * 0.12} ${dy - h * 0.46}Q${-w * 0.1} ${dy - h * 0.22} ${-w * 0.26} ${dy - h * 0.44}Q${-w * 0.4} ${dy - h * 0.32} ${-w * 0.52} ${dy - h * 0.48}Z`, '#fff'); }); });
    [[90, 930, 1.35], [255, 900, 0.95], [1310, 930, 1.4], [1170, 895, 0.85]].forEach((t) => pine(...t));
    path('M0 985Q300 890 700 965T1400 950V1400H0Z', '#f3f9fc'); path('M0 1160Q350 1075 760 1150T1400 1120V1400H0Z', '#dcecf4');
    const coal = (x, y, r) => circle(x, y, r, '#1d2a33');
    const nose = (x, y, s) => group(`transform="translate(${x} ${y}) scale(${s})" filter="url(#soft)"`, () => { path('M0-24Q70-10 128 16Q60 28 0 24Q-16 0 0-24Z', '#ee8130', 'stroke="#d9691c" stroke-width="4" stroke-linejoin="round"'); path('M34-14Q42-2 36 8M70-4Q76 6 70 14', 'none', 'stroke="#c25e17" stroke-width="5" stroke-linecap="round"'); });
    const smile = (x, y, s) => [[-62, 0], [-36, 22], [0, 31], [36, 22], [62, 0]].forEach(([dx, dy]) => coal(x + dx * s, y + dy * s, 8.5 * s));
    const scarf = (x, y, s, c, d) => group(`transform="translate(${x} ${y}) scale(${s})" filter="url(#soft)"`, () => { path('M-108 10L-150 196L-58 214L-36 30Z', d); path('M-150 196L-156 226M-127 201L-133 231M-104 205L-110 235M-81 210L-87 240M-62 214L-68 244', 'none', `stroke="${d}" stroke-width="9" stroke-linecap="round"`); path('M-140 112L-46 130M-131 72L-41 88', 'none', 'stroke="#fff" stroke-width="13"'); path('M-172-40Q0 34 172-40Q190 0 170 34Q0 104-170 34Q-190 0-172-40Z', c); [[-110, -14], [-40, 5], [40, 5], [110, -14]].forEach(([dx, dy]) => path(`M${dx - 9} ${dy - 6}L${dx - 4} ${dy + 62}`, 'none', 'stroke="#fff" stroke-width="13"')); });
    const hat = (x, y, s, rot, c, d, pom) => group(`transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"`, () => { scoop(pom, 0, -196, 132); path('M-146 0C-146-120-86-178 0-178S146-120 146 0Z', c, 'filter="url(#soft)"'); path('M-116-70L-88-104L-58-70L-29-104L0-70L29-104L58-70L88-104L116-70', 'none', 'stroke="#fff" stroke-width="13" stroke-linejoin="round" stroke-linecap="round"'); add(`<rect x="-166" y="-34" width="332" height="68" rx="34" fill="${d}" filter="url(#soft)"/>`); for (let i = -4; i < 5; i += 1) path(`M${i * 34}-20V20`, 'none', 'stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"'); });
    const stick = (d) => path(d, 'none', 'stroke="#7a4b2a" stroke-width="19" stroke-linecap="round" stroke-linejoin="round" filter="url(#soft)"');
    const mitten = (x, y, rot, flip, c) => group(`transform="translate(${x} ${y}) rotate(${rot}) scale(${flip} 1)" filter="url(#soft)"`, () => { path('M-34 0V-62A38 40 0 0 1 42-62V0ZM36-20Q72-34 70-62Q58-82 38-66Z', c, `stroke="${c}" stroke-width="6" stroke-linejoin="round"`); add('<rect x="-44" y="-8" width="94" height="34" rx="16" fill="#fff"/>'); });
    // The two small ones.
    const small = (x, y, f, c, d, pom, tilt) => { scoop(f[0], x, y, 300); scoop(f[1], x, y - 180, 228); hat(x, y - 252, 0.6, tilt, c, d, pom); [[-29, -196], [29, -196]].forEach(([dx, dy]) => coal(x + dx, y + dy, 11)); nose(x, y - 170, 0.45); smile(x, y - 140, 0.58); [-10, 45].forEach((dy) => coal(x, y + dy, 10)); scarf(x, y - 98, 0.53, c, d); };
    small(265, 1100, ['mint_chocolate_chip', 'pistachio'], '#8f6fc0', '#74559f', 'mixed_berry', -7);
    small(1150, 1105, ['strawberry', 'bubblegum'], '#2f8fa8', '#1f7389', 'cotton_candy', 7);
    // The big one.
    stick('M505 700L372 610M430 649L392 662'); mitten(362, 604, -58, 1, '#c8403f');
    scoop('vanilla_sweet_cream', 700, 1050, 560); scoop('coconut', 700, 735, 430); scoop('french_vanilla', 700, 465, 330);
    [[700, 745], [700, 822], [700, 960]].forEach(([x, y]) => coal(x, y, 17));
    part('eyes', () => { [648, 752].forEach((x) => { coal(x, 452, 19); circle(x + 6, 445, 6, '#fff'); }); });
    nose(700, 492, 1); smile(700, 540, 1);
    hat(700, 372, 1.08, -5, '#c8403f', '#a83233', 'strawberry_rhubarb'); scarf(700, 612, 0.98, '#c8403f', '#a83233');
    part('arm', () => { stick('M852 700L1012 560M952 612L1000 622'); mitten(1018, 554, 24, 1, '#c8403f'); });
    path('M0 1290Q250 1215 560 1275T1080 1262T1400 1250V1400H0Z', '#fff');
    for (let i = 0; i < 70; i += 1) { const x = R(10, 1390); const y = R(10, 1230); if (Math.hypot((x - 700) / 420, (y - 740) / 640) > 1 && Math.hypot(x - 265, y - 990) > 270 && Math.hypot(x - 1150, y - 990) > 270) circle(x, y, R(3, 10), '#fff', `opacity="${R(0.65, 0.95)}"`); }
  },
  spring_umbrella() {
    sky([0, '#a9c9dd'], [0.65, '#dcebe6'], [1, '#e8f3dc']);
    [[190, 190, 1.5], [1210, 170, 1.6], [1330, 470, 1], [70, 520, 1.1]].forEach(([x, y, s]) => group(`transform="translate(${x} ${y}) scale(${s})" fill="#fff" opacity=".85"`, () => add('<circle cx="-55" r="38"/><circle cy="-20" r="55"/><circle cx="60" r="42"/><rect x="-90" y="0" width="190" height="40" rx="20"/>')));
    path('M0 1060Q260 930 560 1040T1060 990T1400 1010V1400H0Z', '#a5cf95'); path('M0 1190Q400 1100 800 1180T1400 1150V1400H0Z', '#78b873');
    for (let i = 0; i < 46; i += 1) { const x = R(20, 1380); const y = R(60, 1120); if (x < 190 || x > 1210 || y < 640 - Math.sqrt(Math.max(0, 1 - ((x - 700) / 520) ** 2)) * 520) path('M0-22C9-6 11 0 11 6A11 11 0 0 1-11 6C-11 0-9-6 0-22Z', '#5f9fc4', `opacity="${R(0.35, 0.7)}" transform="translate(${x} ${y}) scale(${R(0.7, 1.1)})"`); }
    path('M700 600V1130Q700 1215 620 1215Q548 1215 548 1145', 'none', 'stroke="#8a5a33" stroke-width="26" stroke-linecap="round" filter="url(#soft)"');
    const edge = [180, 372, 582, 818, 1028, 1220];
    group('filter="url(#drop)"', () => { for (let i = 0; i < 5; i += 1) { const [a, b] = [edge[i], edge[i + 1]]; const side = (k) => { const x = edge[k]; const cx = k === 0 || k === 5 ? x : x + (700 - x) * 0.16; return [cx, k === 0 || k === 5 ? 180 : 330, x]; }; const l = side(i); const r = side(i + 1); path(`M700 150Q${l[0]} ${l[1]} ${a} 655Q${(a + b) / 2} 565 ${b} 655Q${r[0]} ${r[1]} 700 150Z`, ['#f08ca6', '#fff6e3', '#f2c14e', '#fff6e3', '#f08ca6'][i], 'stroke="#fff" stroke-width="5" stroke-linejoin="round"'); } });
    path('M700 155V104', 'none', 'stroke="#8a5a33" stroke-width="20" stroke-linecap="round"');
    [['lemon', 700, 245, 178], ['cotton_candy', 385, 405, 180], ['strawberry_rhubarb', 543, 390, 180], ['cherry', 700, 402, 180], ['french_vanilla', 857, 390, 180], ['matcha', 1015, 405, 180], ['mixed_berry', 285, 545, 172], ['pistachio', 451, 548, 172], ['bubblegum', 617, 545, 172], ['cotton_candy', 783, 545, 172], ['strawberry', 949, 548, 172], ['mango_lime', 1115, 545, 172]].forEach(([n, x, y, d]) => scoop(n, x, y, d, R(-10, 10)));
    const boot = (x, flip, n) => { scoop(n, x - 2 * flip, 905, 200, 6 * flip); group(`transform="translate(${x} 1060) scale(${flip * 1.15} 1.15)" filter="url(#soft)"`, () => { path('M-76-120H64V44Q70 66 120 76Q160 88 156 128H-76Z', '#2f8fa8', 'stroke="#2f8fa8" stroke-width="14" stroke-linejoin="round"'); [[-40, -50], [22, -20], [-36, 22], [30, 62], [-22, 92], [92, 100]].forEach(([dx, dy]) => circle(dx, dy, 11, '#fff6e3', 'opacity=".85"')); path('M-82 122H164V142H-82Z', '#fff6e3', 'stroke="#fff6e3" stroke-width="10" stroke-linejoin="round"'); path('M-84-126H72V-92H-84Z', '#fff6e3', 'stroke="#fff6e3" stroke-width="8" stroke-linejoin="round"'); }); };
    boot(420, -1, 'cardamom'); boot(960, 1, 'bubblegum');
    // Arrowleaf balsamroot, the yellow flower on Missoula's hills in spring.
    const root = (x, y, s) => group(`transform="translate(${x} ${y}) scale(${s})" filter="url(#soft)"`, () => { path('M0 20Q6 80 0 150', 'none', 'stroke="#4f8f4f" stroke-width="9"'); path('M0 150C-60 120-90 70-84 20C-40 40-10 90 0 150C10 90 40 40 84 20C90 70 60 120 0 150Z', '#5fa565'); for (let i = 0; i < 13; i += 1) add(`<ellipse cy="-42" rx="13" ry="32" fill="${i % 2 ? '#f7cf4a' : '#f2bd35'}" transform="rotate(${(i * 360) / 13})"/>`); circle(0, 0, 24, '#b9772a'); circle(0, 0, 15, '#8f5419'); });
    [[95, 1120, 1.05], [215, 1210, 1.15], [1310, 1090, 1.1], [1190, 1205, 1.2], [60, 1300, 0.9], [1340, 1290, 0.95], [700, 1290, 0.8]].forEach((f) => root(...f));
  },
  pumpkin_spice_mug() {
    bg('#2f6f73', '#123c45');
    const leaf = (x, y, s, r, c) => group(`transform="translate(${x} ${y}) rotate(${r}) scale(${s})"`, () => { path('M0 46C-34 34-44 2-30-14L-46-28L-20-32L0-62L20-32L46-28L30-14C44 2 34 34 0 46Z', c); path('M0 72V-40', 'none', 'stroke="#7a3b16" stroke-width="4"'); });
    [[95, 130, 1.05, -30], [270, 250, 0.85, 35], [120, 440, 0.9, 70], [255, 590, 1.05, -15], [90, 760, 0.95, 25], [270, 860, 0.7, -60], [430, 110, 0.9, 15], [700, 70, 0.7, -70], [1240, 110, 1, 30], [1330, 300, 0.85, -40], [1200, 430, 1, 60], [1330, 590, 1.05, -10], [1215, 690, 0.75, 40], [1330, 850, 0.95, -55]].forEach(([x, y, k, a], i) => leaf(x, y, k, a, ['#d9772b', '#f2a53a', '#c8503a', '#e9b95a'][i % 4]));
    add('<rect y="1120" width="1400" height="280" fill="#a5653a"/><rect y="1120" width="1400" height="16" fill="#c58250"/>'); [1205, 1300].forEach((y) => add(`<rect y="${y}" width="1400" height="5" fill="#7d4824" opacity=".6"/>`));
    const stick = (x, y, r, l = 520) => group(`transform="translate(${x} ${y}) rotate(${r})" filter="url(#soft)"`, () => { add(`<rect x="-34" y="${-l / 2}" width="36" height="${l}" rx="16" fill="#9a5426"/><rect x="0" y="${-l / 2}" width="36" height="${l}" rx="16" fill="#b56a34"/><rect x="-5" y="${-l / 2 + 8}" width="9" height="${l - 16}" fill="#6d3614"/>`); });
    stick(1000, 420, 24); stick(935, 370, 10);
    path('M985 800C1190 760 1240 1040 960 1050', 'none', 'stroke="#fff3dc" stroke-width="62" stroke-linecap="round" filter="url(#drop)"');
    const pile = [[700, 270, 262, 0], [565, 425, 285, -24], [838, 425, 285, 28], [700, 520, 292, 8], [470, 600, 282, 40], [930, 600, 282, -14], [620, 650, 280, -50], [800, 655, 280, 16]];
    pile.forEach(([x, y, d, r]) => scoop('pumpkin_spice', x, y, d, r));
    pile.forEach(([x, y, d]) => { for (let i = 0; i < 13; i += 1) { const a = R(0, Math.PI * 2); const q = Math.sqrt(rnd()) * d * 0.27; circle(x + Math.cos(a) * q, y - d * 0.06 + Math.sin(a) * q * 0.8, R(2.5, 5.5), ['#8f4a1c', '#a85a26', '#6d3614'][i % 3], 'opacity=".7"'); } });
    path('M345 700H1055L1010 1060Q990 1165 880 1165H520Q410 1165 390 1060Z', '#fff3dc', 'filter="url(#drop)" stroke="#fff3dc" stroke-width="26" stroke-linejoin="round"');
    path('M345 712H1055L1050 752H350Z', '#ee8130');
    group('transform="translate(700 955)"', () => { [[-88, 78, '#e07222'], [88, 78, '#e07222'], [-46, 84, '#f28e3c'], [46, 84, '#f28e3c'], [0, 62, '#f79a4a']].forEach(([x, rx, c]) => add(`<ellipse cx="${x}" rx="${rx}" ry="122" fill="${c}"/>`)); path('M-14-112Q-10-160-44-176L-16-190Q18-160 18-112Z', '#4f7a3f'); path('M20-130C60-180 110-170 128-140C96-112 56-112 20-130Z', '#6a9a50'); });
    const pumpkin = (x, y, s, c) => group(`transform="translate(${x} ${y}) scale(${s})" filter="url(#drop)"`, () => { [[-80, 72, 0], [80, 72, 0], [-42, 78, 1], [42, 78, 1], [0, 56, 2]].forEach(([dx, rx, k]) => add(`<ellipse cx="${dx}" rx="${rx}" ry="104" fill="${c[k]}"/>`)); path('M-14-94Q-12-138-40-152L-12-164Q18-138 18-94Z', '#5b6b35'); });
    pumpkin(175, 1130, 1.15, ['#d9691c', '#ee8130', '#f79a4a']); pumpkin(1235, 1150, 1, ['#e9dcc0', '#f6ecd6', '#fffaf0']); pumpkin(325, 1215, 0.62, ['#e9dcc0', '#f6ecd6', '#fffaf0']);
    group('transform="translate(1050 1235)" filter="url(#soft)"', () => { for (let i = 0; i < 8; i += 1) path('M0 0C-20-18-16-48 0-66C16-48 20-18 0 0Z', '#8f4a1c', `transform="rotate(${i * 45})"`); for (let i = 0; i < 8; i += 1) add(`<ellipse cy="-36" rx="6" ry="11" fill="#d9a066" transform="rotate(${i * 45})"/>`); });
  },
  easter_egg() {
    sky([0, '#bfe3f2'], [0.7, '#e6f4ee'], [1, '#cfeccb']);
    [[180, 180, 1.2], [1180, 150, 1.4], [1290, 420, 0.8], [70, 480, 0.8]].forEach(([x, y, s]) => group(`transform="translate(${x} ${y}) scale(${s})" fill="#fff" opacity=".9"`, () => add('<circle cx="-55" r="38"/><circle cy="-20" r="55"/><circle cx="60" r="42"/><rect x="-90" y="0" width="190" height="40" rx="20"/>')));
    path('M0 1130Q350 1030 700 1110T1400 1080V1400H0Z', '#8fce86'); path('M0 1220Q400 1130 800 1210T1400 1180V1400H0Z', '#6dba6c');
    const egg = (x, y, s, c, c2, rot) => group(`transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" filter="url(#soft)"`, () => { path('M0-70C38-70 56-12 56 18A56 52 0 0 1-56 18C-56-12-38-70 0-70Z', c); path('M-52-2L-35-18L-17-2L0-18L17-2L35-18L52-2L55 14L35-2L17 14L0-2L-17 14L-35-2L-55 14Z', c2); });
    const tulip = (x, y, s, c) => group(`transform="translate(${x} ${y}) scale(${s})"`, () => { path('M-4 0V130H4V0Z', '#3f8f4f'); path('M0 130C-50 110-55 60-48 40C-20 60-4 90 0 130C4 90 20 60 48 40C55 60 50 110 0 130Z', '#4fa65d'); path('M-36-50L-18-22L0-56L18-22L36-50V-8A36 34 0 0 1-36-8Z', c); });
    [[90, 1085, 1.1, '#f08ca6'], [215, 1120, 0.9, '#f2c14e'], [1190, 1090, 1, '#b9a7e0'], [1310, 1060, 1.2, '#f08ca6']].forEach((t) => tulip(...t));
    path('M700 95C985 95 1160 500 1160 790A460 440 0 0 1 240 790C240 500 415 95 700 95Z', '#fffaf0', 'filter="url(#drop)"');
    defs += '<clipPath id="egg"><path d="M700 122C965 122 1133 510 1133 790A433 413 0 0 1 267 790C267 510 435 122 700 122Z"/></clipPath>';
    group('clip-path="url(#egg)"', () => {
      add('<rect x="200" y="100" width="1000" height="235" fill="#f7cfd9"/><rect x="200" y="335" width="1000" height="265" fill="#cfe9f4"/><rect x="200" y="600" width="1000" height="265" fill="#fdeeb8"/><rect x="200" y="865" width="1000" height="400" fill="#ddd2f3"/>');
      [[335, '#f08ca6'], [600, '#4fb3a0'], [865, '#e8a93a']].forEach(([y, c]) => path(`M200 ${y}${[...Array(20)].map((_, i) => `L${225 + i * 50} ${y + (i % 2 ? 22 : -22)}`).join('')}`, 'none', `stroke="${c}" stroke-width="13" stroke-linejoin="round"`));
    });
    scoop('strawberry', 700, 228, 200, 5);
    [['cotton_candy', 505], ['cherry', 700], ['lemon', 895]].forEach(([n, x]) => scoop(n, x, 467, 222, R(-9, 9)));
    [['french_vanilla', 400], ['bubblegum', 600], ['matcha', 800], ['funfetti_cake', 1000]].forEach(([n, x]) => scoop(n, x, 732, 222, R(-9, 9)));
    [['mixed_berry', 490], ['cookies_and_cream', 700], ['mango_lime', 910]].forEach(([n, x]) => scoop(n, x, 1003, 228, R(-9, 9)));
    part('eggs', () => { egg(150, 1290, 1.05, '#f7cfd9', '#d4577b', -14); egg(330, 1315, 0.9, '#cfe9f4', '#3e8fb5', 10); egg(1090, 1310, 0.95, '#fdeeb8', '#e8a93a', -8); egg(1265, 1275, 1.1, '#ddd2f3', '#7f63b8', 14); });
  },
  mothers_day_bouquet() {
    bg('#fbe3e8', '#efb9c6');
    for (let i = 0; i < 34; i += 1) path(HEART, ['#fff', '#e88aa2', '#d4577b'][i % 3], `opacity="${R(0.35, 0.7)}" transform="translate(${R(20, 1380)} ${R(20, 1380)}) rotate(${R(-25, 25)}) scale(${R(0.3, 0.8)})"`);
    const fl = [['mixed_berry', 700, 250, 218, '#fff', 12], ['strawberry', 450, 330, 205, '#e88aa2', 10], ['french_vanilla', 950, 330, 205, '#f7d774', 11], ['cherry', 575, 545, 215, '#fff', 12], ['lemon', 825, 540, 212, '#b9a7e0', 11], ['bubblegum', 320, 590, 200, '#fff3d6', 10], ['cotton_candy', 1080, 590, 200, '#fff', 12], ['vanilla_sweet_cream', 700, 780, 205, '#d4577b', 11]];
    fl.forEach(([, x, y]) => path(`M${x} ${y}Q${(x + 700) / 2} ${y + 330} 700 1130`, 'none', 'stroke="#4d9460" stroke-width="13"'));
    [[250, 420, -50], [1150, 420, 50], [220, 740, -75], [1180, 740, 75], [580, 130, -20], [830, 130, 20], [420, 800, -40], [980, 800, 40]].forEach(([x, y, r]) => path('M0 90C-55 30-45-50 0-95C45-50 55 30 0 90Z', '#6fb57d', `transform="translate(${x} ${y}) rotate(${r})" filter="url(#soft)"`));
    path('M330 760L700 1330L1070 760Q880 900 700 880Q520 900 330 760Z', '#fff8ec', 'filter="url(#drop)"');
    fl.forEach(([n, x, y, d, c, k]) => { group('filter="url(#soft)"', () => { for (let i = 0; i < k; i += 1) add(`<ellipse cx="${x}" cy="${y - d * 0.5}" rx="${d * 0.19}" ry="${d * 0.25}" fill="${c}" transform="rotate(${(i * 360) / k} ${x} ${y})"/>`); }); scoop(n, x, y, d, R(-10, 10)); });
    path('M330 760Q470 900 640 985L700 1330Z', '#f3dfc6', 'filter="url(#soft)"'); path('M1070 760Q930 900 760 985L700 1330Z', '#f8e8d2', 'filter="url(#soft)"');
    path('M700 1085C600 1000 530 1040 540 1100C550 1160 640 1150 700 1100C760 1150 850 1160 860 1100C870 1040 800 1000 700 1085Z', '#c2456e', 'filter="url(#soft)"'); path('M690 1100L620 1260L668 1240L700 1120L732 1240L780 1260L710 1100Z', '#a83459'); circle(700, 1098, 27, '#d4577b');
  },
  memorial_day_star() {
    bg('#174f6c', '#0a2d40');
    for (let i = 0; i < 46; i += 1) path(star(R(0, 1400), R(0, 1400), R(7, 17)), '#fff', `opacity="${R(0.25, 0.7)}"`);
    const fan = (x, y, r) => group(`transform="translate(${x} ${y})" filter="url(#drop)"`, () => { [[r, '#c8403f'], [r * 0.7, '#fff8ec'], [r * 0.4, '#1d5a7d']].forEach(([q, c]) => path(`M${-q} 0A${q} ${q} 0 0 0 ${q} 0Z`, c)); for (let a = 18; a < 180; a += 18) add(`<line x1="0" y1="0" x2="${Math.cos(rad(a)) * r}" y2="${Math.sin(rad(a)) * r}" stroke="#000" stroke-opacity=".13" stroke-width="4"/>`); });
    [[233, 0], [700, 0], [1167, 0]].forEach(([x]) => fan(x, 0, 232));
    path(star(700, 770, 640, 0.55), '#fff8ec', 'filter="url(#drop)" stroke="#fff8ec" stroke-width="40" stroke-linejoin="round"');
    path(star(700, 770, 612, 0.55), 'none', 'stroke="#c8403f" stroke-width="9" stroke-linejoin="round"');
    const f = ['vanilla_sweet_cream', 'cherry', 'strawberry', 'mixed_berry', 'coconut'];
    [0, 72, 144, 216, 288].forEach((a, i) => { const t = rad(a); scoop(f[i], 700 + Math.sin(t) * 418, 770 - Math.cos(t) * 418, 225, R(-10, 10)); });
    [36, 108, 180, 252, 324].forEach((a, i) => { const t = rad(a); scoop(['cookies_and_cream', 'white_chocolate_macadamia', 'chocolate_raspberry', 'sea_salt', 'chocolate'][i], 700 + Math.sin(t) * 232, 770 - Math.cos(t) * 232, 212, R(-10, 10)); });
    scoop('mixed_berry', 700, 770, 262);
  },
  fathers_day_tie() {
    defs = '<linearGradient id="bg"><stop offset="0" stop-color="#8fc0d8"/><stop offset="1" stop-color="#6ba6c4"/></linearGradient>';
    for (let x = 0; x < 1400; x += 56) add(`<rect x="${x}" width="5" height="1400" fill="#fff" opacity=".28"/>`);
    add('<rect x="640" y="0" width="120" height="1400" fill="#fff" opacity=".16"/>');
    const tie = 'M600 300L800 300L905 1010L700 1290L495 1010Z';
    defs += `<clipPath id="tie"><path d="${tie}"/></clipPath>`;
    part('tie', () => {
    path(tie, '#073a50', 'filter="url(#drop)" stroke="#073a50" stroke-width="22" stroke-linejoin="round"');
    group('clip-path="url(#tie)"', () => { for (let y = 100; y < 1700; y += 130) path(`M400 ${y}L1000 ${y - 300}V${y - 262}L400 ${y + 38}Z`, '#c97b47'); });
    [['chocolate_chocolate_potato_chip', 700, 435, 215], ['salted_caramel', 700, 615, 240], ['rocky_road', 700, 812, 262], ['coffee', 700, 1010, 268]].forEach(([n, x, y, d]) => scoop(n, x, y, d, R(-8, 8)));
    });
    part('collar', () => {
    path('M575 120H825L790 318H610Z', '#0f5676', 'filter="url(#drop)" stroke="#0f5676" stroke-width="18" stroke-linejoin="round"');
    scoop('peanut_butter_cup', 700, 215, 205);
    path('M700 95L330 0H60L395 430L610 150Z', '#fffaf2', 'filter="url(#drop)"'); path('M700 95L1070 0H1340L1005 430L790 150Z', '#fffaf2', 'filter="url(#drop)"');
    path('M385 398L596 128', 'none', 'stroke="#c9d9e0" stroke-width="5" stroke-dasharray="16 10"'); path('M1015 398L804 128', 'none', 'stroke="#c9d9e0" stroke-width="5" stroke-dasharray="16 10"');
    });
    path('M950 790H1270V1080Q1270 1150 1110 1190Q950 1150 950 1080Z', '#7fb5d0', 'filter="url(#soft)"'); path('M950 790H1270V850H950Z', '#94c4db');
    [['turtle', 1035, 755], ['butterscotch_creme_brulee', 1185, 750]].forEach(([n, x, y]) => scoop(n, x, y, 195, R(-8, 8)));
    path('M950 800H1270V1080Q1270 1150 1110 1190Q950 1150 950 1080Z', '#7fb5d0'); path('M950 800H1270V855H950Z', '#a3cee2'); path('M966 872V1076Q970 1134 1110 1170Q1250 1134 1254 1076V872', 'none', 'stroke="#fff" stroke-width="4" stroke-dasharray="14 9"');
  },
  july_4_flag() {
    bg('#123f5c', '#051f30');
    dots(110, '#fff');
    burst(200, 165, 150, '#e8625f', '#fff4dc'); burst(1210, 150, 155, '#a8d4e6', '#fff4dc'); burst(700, 110, 115, '#f2c14e', '#fff4dc', 16); burst(170, 1255, 140, '#a8d4e6', '#f2c14e'); burst(1235, 1260, 145, '#e8625f', '#fff4dc'); burst(700, 1310, 100, '#fff4dc', '#e8625f', 16);
    path('M150 310Q425 250 700 310T1250 310V1090Q975 1150 700 1090T150 1090Z', '#fff8ec', 'filter="url(#drop)"');
    defs += '<clipPath id="flag"><path d="M172 330Q430 274 700 332T1228 330V1070Q975 1128 700 1068T172 1070Z"/></clipPath>';
    group('clip-path="url(#flag)"', () => { for (let i = 0; i < 6; i += 1) add(`<rect x="150" y="${290 + i * 137}" width="1100" height="137" fill="${i % 2 ? '#fff8ec' : '#d95b59'}"/>`); add('<rect x="150" y="270" width="500" height="431" fill="#1d5a7d"/>'); });
    for (let r = 0; r < 4; r += 1) for (let c = 0; c < (r % 2 ? 4 : 5); c += 1) path(star(222 + c * 92 + (r % 2 ? 46 : 0), 378 + r * 84, 27), '#fff');
    const red = ['cherry', 'mixed_berry', 'bubblegum', 'cherry', 'mixed_berry', 'chocolate_raspberry']; const white = ['vanilla_sweet_cream', 'coconut', 'sea_salt', 'strawberry', 'cardamom', 'creamsicle'];
    const wave = (x) => Math.sin(((x - 150) / 550) * Math.PI * 1) * -14;
    for (let r = 0; r < 5; r += 1) { const xs = r < 3 ? [730, 885, 1040, 1185] : [225, 385, 545, 705, 865, 1025, 1180]; xs.forEach((x, k) => scoop((r % 2 ? white : red)[(k + r) % 6], x, 385 + r * 157 + wave(x), 186, R(-14, 14))); }
  },
  summer_sun() {
    sky([0, '#5fb9dd'], [0.72, '#bfe7f2'], [1, '#bfe7f2']);
    [[165, 200, 1.3], [1230, 260, 1.5], [1150, 90, 0.8]].forEach(([x, y, s]) => group(`transform="translate(${x} ${y}) scale(${s})" fill="#fff" opacity=".95"`, () => add('<circle cx="-55" r="38"/><circle cy="-20" r="55"/><circle cx="60" r="42"/><rect x="-90" y="0" width="190" height="40" rx="20"/>')));
    const C = [700, 640];
    part('rays', () => group('filter="url(#drop)"', () => { for (let i = 0; i < 16; i += 1) path(`M${C[0] - 62} ${C[1] - 400}L${C[0]} ${C[1] - (i % 2 ? 540 : 590)}L${C[0] + 62} ${C[1] - 400}Z`, i % 2 ? '#f7a64a' : '#f2c14e', `transform="rotate(${i * 22.5} ${C[0]} ${C[1]})"`); }));
    part('sun', () => {
    circle(C[0], C[1], 432, '#fbd66b', 'filter="url(#soft)"');
    const f = ['mango_lime', 'bubblegum', 'french_vanilla', 'creamsicle', 'peaches_and_cream', 'lemon', 'mango_lime', 'bubblegum', 'french_vanilla', 'key_lime_pie'];
    f.forEach((n, i) => { const a = rad(i * 36); scoop(n, C[0] + Math.sin(a) * 325, C[1] - Math.cos(a) * 325, 225, R(-12, 12)); });
    circle(C[0], C[1], 214, '#fff3c4', 'filter="url(#soft)"');
    group('filter="url(#soft)"', () => { path(`M530 585H870`, 'none', 'stroke="#073a50" stroke-width="16"'); path('M530 580H690V620A78 78 0 0 1 534 620Z', '#073a50'); path('M710 580H870L866 620A78 78 0 0 1 710 620Z', '#073a50'); });
    path('M560 598L600 598L570 650Z', '#fff', 'opacity=".3"'); path('M740 598L780 598L750 650Z', '#fff', 'opacity=".3"');
    path('M605 722Q700 815 795 722', 'none', 'stroke="#073a50" stroke-width="14" stroke-linecap="round"'); circle(578, 728, 24, '#f08ca6', 'opacity=".75"'); circle(822, 728, 24, '#f08ca6', 'opacity=".75"');
    });
    part('waves', () => [['#3e9cc4', 1165, 0], ['#2a83ac', 1235, 60], ['#17678f', 1310, 20]].forEach(([c, y, o]) => path(`M${-120 + o} ${y}${[...Array(12)].map(() => 'q35-52 70 0t70 0').join('')}V1420H-120Z`, c)));
  },
  labor_day_cone() {
    sky([0, '#5e4a86'], [0.35, '#d4577b'], [0.68, '#f7a64a'], [1, '#fbd66b']);
    circle(700, 900, 300, '#fff3c4', 'opacity=".75"');
    path('M0 1010L190 800L330 930L520 720L690 900L860 760L1040 930L1210 780L1400 960V1400H0Z', '#7d4a78'); path('M0 1100L240 930L460 1060L700 950L960 1080L1180 940L1400 1070V1400H0Z', '#55386a');
    path('M0 1185H1400V1400H0Z', '#2d3f66'); for (let i = 0; i < 26; i += 1) add(`<rect x="${R(0, 1250)}" y="${R(1200, 1385)}" width="${R(60, 190)}" height="6" rx="3" fill="#fbd66b" opacity="${R(0.2, 0.55)}"/>`);
    part('birds', () => [[190, 260], [280, 210], [1130, 230], [1215, 290], [1060, 330]].forEach(([x, y]) => path(`M${x - 34} ${y - 12}Q${x - 14} ${y - 26} ${x} ${y}Q${x + 14} ${y - 26} ${x + 34} ${y - 12}`, 'none', 'stroke="#3a2b57" stroke-width="7" stroke-linecap="round"')));
    cone(700, 865, 400, 440);
    [['chocolate', 590, 800, 285], ['strawberry', 815, 800, 285], ['salted_caramel', 700, 720, 290], ['cherry', 590, 560, 278], ['mango_lime', 812, 555, 278], ['cotton_candy', 700, 420, 280], ['vanilla_sweet_cream', 700, 235, 260]].forEach(([n, x, y, d]) => scoop(n, x, y, d, R(-8, 8)));
  },
  halloween_pail() {
    bg('#5b3f8c', '#1f1238');
    circle(1010, 330, 255, '#fdeeb8', 'filter="url(#glow)"'); circle(930, 260, 32, '#eed994'); circle(1090, 400, 45, '#eed994'); circle(1110, 220, 22, '#eed994');
    dots(100, '#fff');
    const bat = (x, y, s, r) => path('M0-12L-8-26L-13-12C-40-40-80-34-110-10C-84-12-74 0-70 14C-54 2-38 6-30 20C-20 10-8 14 0 30C8 14 20 10 30 20C38 6 54 2 70 14C74 0 84-12 110-10C80-34 40-40 13-12L8-26Z', '#160b2a', `transform="translate(${x} ${y}) rotate(${r}) scale(${s})"`);
    bat(270, 210, 1.3, -10); bat(1130, 215, 0.9, 12); bat(130, 520, 0.8, 8); bat(1290, 620, 0.9, -12); bat(500, 100, 0.7, 6);
    group('stroke="#cdbfe8" stroke-width="3" fill="none" opacity=".55"', () => { [0, 22, 45, 68, 90].forEach((a) => add(`<line x1="0" y1="0" x2="${Math.cos(rad(a)) * 330}" y2="${Math.sin(rad(a)) * 330}"/>`)); [90, 160, 230, 300].forEach((r) => path(`M${r} 0Q${r * 0.86} ${r * 0.16} ${Math.cos(rad(22)) * r} ${Math.sin(rad(22)) * r}Q${r * 0.74} ${r * 0.48} ${Math.cos(rad(45)) * r} ${Math.sin(rad(45)) * r}Q${r * 0.48} ${r * 0.74} ${Math.cos(rad(68)) * r} ${Math.sin(rad(68)) * r}Q${r * 0.16} ${r * 0.86} 0 ${r}`, 'none')); });
    path('M0 1210Q350 1140 700 1200T1400 1170V1400H0Z', '#160b2a');
    path('M330 720C330 160 1070 160 1070 720', 'none', 'stroke="#160b2a" stroke-width="20"');
    [['matcha', 430, 610, 250], ['cookies_and_cream', 970, 610, 250], ['chocolate_chocolate_potato_chip', 580, 475, 262], ['pumpkin_spice', 820, 470, 262], ['bubblegum', 700, 330, 245], ['mixed_berry', 700, 590, 275], ['peaches_and_cream', 540, 690, 240], ['rocky_road', 865, 690, 240]].forEach(([n, x, y, d]) => scoop(n, x, y, d, R(-10, 10)));
    group('filter="url(#drop)"', () => { [[700, 960, 200, '#ee8130'], [470, 965, 205, '#e07222'], [930, 965, 205, '#e07222'], [580, 970, 200, '#f28e3c'], [820, 970, 200, '#f28e3c'], [700, 975, 160, '#f79a4a']].forEach(([x, y, rx, c]) => add(`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="282" fill="${c}"/>`)); });
    add('<ellipse cx="700" cy="722" rx="372" ry="46" fill="#c25e17"/><ellipse cx="700" cy="716" rx="352" ry="34" fill="#7a3508"/>');
    [['matcha', 455, 652, 190], ['peaches_and_cream', 620, 655, 215], ['rocky_road', 790, 652, 215], ['cookies_and_cream', 945, 652, 190]].forEach(([n, x, y, d]) => scoop(n, x, y, d));
    const face = '#2a1330'; part('eyes', () => { path('M510 940L585 830L650 940Z', face); path('M750 940L815 830L890 940Z', face); }); path('M670 1005L700 955L730 1005Z', face); path('M465 1035Q700 1140 935 1035Q880 1200 700 1205Q520 1200 465 1035ZM590 1080V1125H645V1096ZM755 1096V1125H810V1080ZM665 1203V1150H735V1203Z', face, 'fill-rule="evenodd"');
  },
  thanksgiving_turkey() {
    bg('#e9b26a', '#b3622c');
    const leaf = (x, y, s, r, c) => group(`transform="translate(${x} ${y}) rotate(${r}) scale(${s})" opacity=".8"`, () => { path('M0 46C-34 34-44 2-30-14L-46-28L-20-32L0-62L20-32L46-28L30-14C44 2 34 34 0 46Z', c); path('M0 72V-40', 'none', 'stroke="#7a3b16" stroke-width="4"'); });
    for (let i = 0; i < 34; i += 1) leaf(R(20, 1380), R(20, 1380), R(0.6, 1.2), R(-90, 90), ['#c8403f', '#d9772b', '#f2c14e', '#8f4a1c'][i % 4]);
    const C = [700, 860]; const f = ['pumpkin_spice', 'cherry', 'maple_candied_bacon', 'mixed_berry', 'butterscotch_creme_brulee', 'chocolate_raspberry', 'apple_pie', 'bubblegum', 'butter_pecan']; const col = ['#c8403f', '#f2c14e', '#d9772b', '#7a3b16'];
    f.forEach((n, i) => { const a = -100 + i * 25; path(`M${C[0] - 34} ${C[1]}L${C[0] - 122} ${C[1] - 560}A122 122 0 0 1 ${C[0] + 122} ${C[1] - 560}L${C[0] + 34} ${C[1]}Z`, col[i % 4], `transform="rotate(${a} ${C[0]} ${C[1]})" filter="url(#soft)" stroke="#fff3dc" stroke-width="7"`); });
    f.forEach((n, i) => { const t = rad(-100 + i * 25); scoop(n, C[0] + Math.sin(t) * 548, C[1] - Math.cos(t) * 548, 222, R(-10, 10)); });
    [[600, 1235], [800, 1235]].forEach(([x, y]) => path(`M${x} ${y - 90}V${y}M${x} ${y}L${x - 48} ${y + 42}M${x} ${y}V${y + 52}M${x} ${y}L${x + 48} ${y + 42}`, 'none', 'stroke="#f2a53a" stroke-width="17" stroke-linecap="round"'));
    scoop('chocolate_chocolate_potato_chip', 700, 990, 520, 0); part('head', () => scoop('chocolate', 700, 700, 330, 0));
    part('face', () => {
    circle(645, 690, 40, '#fff'); circle(755, 690, 40, '#fff'); circle(652, 696, 20, '#1d1410'); circle(748, 696, 20, '#1d1410'); circle(658, 689, 7, '#fff'); circle(754, 689, 7, '#fff');
    path('M725 742C770 770 760 850 728 850C700 850 705 790 715 745Z', '#c8403f', 'filter="url(#soft)"'); path('M662 730H738L700 795Z', '#f2a53a', 'filter="url(#soft)" stroke="#f2a53a" stroke-width="8" stroke-linejoin="round"');
    });
  }
};

function draw() {
  const [name, query] = location.hash.slice(1).split('?');
  const ask = new URLSearchParams(query);
  show = { only: ask.get('only'), without: ask.get('without')?.split(',') };
  seed = 7; out = []; kept = []; defs = '';
  if (!scenes[name]) { document.body.innerHTML = Object.keys(scenes).map((key) => `<p><a href="#${key}">${key}</a></p>`).join(''); return; }
  scenes[name]();
  document.body.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1400" viewBox="0 0 1400 1400"><defs>
    <filter id="drop" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="12" stdDeviation="13" flood-opacity=".4"/></filter>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-opacity=".28"/></filter>
    <filter id="paper" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-opacity=".35"/></filter>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="40" flood-color="#fdeeb8" flood-opacity=".6"/></filter>
    ${defs}</defs>${show.only ? kept.join('') : `<rect width="1400" height="1400" fill="url(#bg)"/>${out.join('')}`}</svg>`;
}
window.addEventListener('hashchange', draw);
draw();
