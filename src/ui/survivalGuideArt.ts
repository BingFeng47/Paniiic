/**
 * Survival_Guide art: original SVG built from constant shapes with `svgEl`, like the Result_Screen
 * pumpkin. No colour literal lives here: every part carries a `guide-*` class and
 * src/styles/guide.css paints it with theme.css custom properties. The jack-o'-lanterns are the
 * Result_Screen's own `pumpkinArt()`. Every piece is decorative and hidden from assistive
 * technology; the words it draws come from SURVIVAL_GUIDE_COPY.art.
 *
 * Coordinates are in each SVG's own viewBox. Gradient, pattern and filter ids carry a prefix that
 * is unique per Survival_Guide, so two guides in one document could never share them.
 */
import type { WeaponId } from '../game/economy';
import { buildManifest } from '../render/sprites/manifest';
import { placeholderFrames } from '../render/sprites/placeholder';
import { SPRITE_MODULES } from '../render/sprites/spriteModules';
import { pumpkinArt } from './resultPumpkin';
import { svgEl } from './svgEl';
import { SURVIVAL_GUIDE_COPY } from './survivalGuideCopy';

type Attrs = Readonly<Record<string, string | number>>;
const ART = SURVIVAL_GUIDE_COPY.art;

/* ---- Small builders --------------------------------------------------------------------------- */

const g = (attrs: Attrs, ...kids: SVGElement[]): SVGGElement => svgEl('g', attrs, ...kids);
const path = (cls: string, d: string, extra: Attrs = {}): SVGPathElement => svgEl('path', { class: cls, d, ...extra });
const rect = (cls: string, x: number, y: number, w: number, h: number, extra: Attrs = {}): SVGRectElement =>
  svgEl('rect', { class: cls, x, y, width: w, height: h, ...extra });
const circle = (cls: string, cx: number, cy: number, r: number): SVGCircleElement => svgEl('circle', { class: cls, cx, cy, r });
const ellipse = (cls: string, cx: number, cy: number, rx: number, ry: number, extra: Attrs = {}): SVGEllipseElement =>
  svgEl('ellipse', { class: cls, cx, cy, rx, ry, ...extra });
function text(cls: string, x: number, y: number, words: string, extra: Attrs = {}): SVGTextElement {
  const el = svgEl('text', { class: cls, x, y, ...extra });
  el.textContent = words;
  return el;
}
/** A decorative SVG root. */
const art = (cls: string, viewBox: string, ...kids: SVGElement[]): SVGSVGElement =>
  svgEl('svg', { class: cls, viewBox, 'aria-hidden': 'true', focusable: 'false' }, ...kids);
/** A gradient whose stops are painted by CSS classes. */
function gradient(
  kind: 'linearGradient' | 'radialGradient',
  id: string,
  attrs: Attrs,
  stops: readonly (readonly [number, string])[],
): SVGElement {
  return svgEl(kind, { id, ...attrs }, ...stops.map(([offset, cls]) => svgEl('stop', { class: cls, offset })));
}
/** The Result_Screen jack-o'-lantern, placed as a nested SVG at (x, y) with the given width. */
function pumpkinAt(x: number, y: number, w: number): SVGSVGElement {
  const p = pumpkinArt();
  p.setAttribute('x', String(x));
  p.setAttribute('y', String(y));
  p.setAttribute('width', String(w));
  p.setAttribute('height', String((w * 120) / 160));
  return p;
}

/** Ids for one guide. */
export interface ArtIds {
  readonly prefix: string;
}
const id = (ids: ArtIds, name: string): string => `${ids.prefix}-${name}`;
const url = (ids: ArtIds, name: string): string => `url(#${id(ids, name)})`;

/* ---- Ghost (the boot splash mark: round top, scalloped hem) ------------------------------------ */

const GHOST =
  'M0 42A42 42 0 0 1 84 42V100H82.5A9 9 0 0 0 64.5 100H61.5A9 9 0 0 0 43.5 100H40.5A9 9 0 0 0 22.5 100H19.5A9 9 0 0 0 1.5 100H0Z';

function ghostDefs(ids: ArtIds, key: string): SVGElement[] {
  return [
    gradient('linearGradient', id(ids, `${key}-ghost`), { x1: 0, y1: 0, x2: 0, y2: 1 }, [
      [0.3, 'guide-ghost-light'],
      [1, 'guide-ghost-dark'],
    ]),
    svgEl('filter', { id: id(ids, `${key}-ghost-glow`), x: '-40%', y: '-40%', width: '180%', height: '180%' },
      svgEl('feGaussianBlur', { stdDeviation: 9 })),
  ];
}
function ghost(ids: ArtIds, key: string, transform: string, mouth: boolean): SVGGElement {
  return g(
    { class: 'guide-ghost', transform },
    path('guide-ghost-glow', GHOST, { filter: url(ids, `${key}-ghost-glow`) }),
    path('guide-ghost-body', GHOST, { fill: url(ids, `${key}-ghost`) }),
    ellipse('guide-ghost-eye', 29, 41, 6, 10),
    ellipse('guide-ghost-eye', 55, 41, 6, 10),
    ...(mouth ? [ellipse('guide-ghost-eye guide-ghost-mouth', 42, 64, 5.5, 8)] : []),
  );
}

/* ---- Bats, web and spider ----------------------------------------------------------------------- */

const BAT = 'M0 3C-2 0-5-1-7 0C-9-4-13-5-16-3C-14-1-14 2-15 4C-12 2-9 3-8 5C-6 3-3 4 0 7C3 4 6 3 8 5C9 3 12 2 15 4C14 2 14-1 16-3C13-5 9-4 7 0C5-1 2 0 0 3Z';
const BAT_EARS = 'M-2.5 1L-2 -3L-0.5 0H0.5L2 -3L2.5 1Z';
const bat = (x: number, y: number, s: number, rot: number): SVGGElement =>
  g({ transform: `translate(${x} ${y}) rotate(${rot}) scale(${s})` }, path('guide-bat', BAT), path('guide-bat-ears', BAT_EARS));

/** A corner web at (cx, cy) whose threads fan out to the left and down. */
function web(cx: number, cy: number, r: number): SVGPathElement {
  const angles = [180, 157.5, 135, 112.5, 90].map((a) => (a * Math.PI) / 180);
  const pt = (a: number, rr: number): string => `${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`;
  let d = angles.map((a) => `M${cx} ${cy}L${pt(a, r)}`).join('');
  for (const rr of [r * 0.25, r * 0.45, r * 0.68, r * 0.92]) {
    for (let i = 0; i < angles.length - 1; i++) {
      const a = angles[i]!;
      const b = angles[i + 1]!;
      d += `M${pt(a, rr)}Q${pt((a + b) / 2, rr * 0.82)} ${pt(b, rr)}`;
    }
  }
  return path('guide-web', d);
}
function spider(x: number, y: number, threadTop: number): SVGGElement {
  return g(
    {},
    path('guide-web guide-spider-thread', `M${x} ${threadTop}V${y - 4}`),
    g(
      { class: 'guide-spider', transform: `translate(${x} ${y})` },
      path('guide-spider-legs', 'M-3 0Q-8 -5 -11 -2M-3 2Q-9 0 -12 4M-3 3Q-8 6 -10 10M-2 4Q-5 9 -6 13M3 0Q8 -5 11 -2M3 2Q9 0 12 4M3 3Q8 6 10 10M2 4Q5 9 6 13'),
      ellipse('guide-spider-body', 0, 3, 5, 6),
      circle('guide-spider-body', 0, -3.5, 3),
      circle('guide-spider-eye', -1.2, -3.8, 0.8),
      circle('guide-spider-eye', 1.2, -3.8, 0.8),
    ),
  );
}

/* ---- Pieces ----------------------------------------------------------------------------------- */

/** Bats flying over the dimmed desktop, in Screen px (1024 × 768). */
export function desktopBatsArt(): SVGSVGElement {
  return art(
    'guide-bats',
    '0 0 1024 768',
    bat(965, 50, 1.3, -10),
    bat(1000, 92, 0.9, 12),
    bat(940, 120, 0.7, -4),
    bat(36, 600, 1.1, 8),
    bat(78, 650, 0.8, -12),
  );
}

const STARS: readonly (readonly [number, number])[] = [
  [43, 10], [183, 56], [303, 4], [443, 52], [523, 8], [573, 48], [625, 4], [733, 52], [353, 46], [133, 2],
];

/** The banner sky: stars, a full moon with bats, a corner web with a spider, and a ghost (790 × 66). */
export function bannerArt(ids: ArtIds): SVGSVGElement {
  return art(
    'guide-banner-art',
    '0 0 790 66',
    svgEl('defs', {},
      ...ghostDefs(ids, 'banner'),
      gradient('radialGradient', id(ids, 'moon-glow'), { cx: '50%', cy: '50%', r: '50%' }, [
        [0.4, 'guide-moon-glow-core'],
        [1, 'guide-moon-glow-edge'],
      ]),
    ),
    ...STARS.map(([x, y], i) => svgEl('circle', { class: 'guide-star', cx: x, cy: y, r: i % 3 === 0 ? 1.1 : 0.8 })),
    svgEl('circle', { class: 'guide-moon-glow', cx: 683, cy: 28, r: 38, fill: url(ids, 'moon-glow') }),
    circle('guide-moon', 683, 28, 20),
    circle('guide-moon-crater', 676, 22, 4),
    circle('guide-moon-crater', 689, 36, 3),
    circle('guide-moon-crater', 691, 21, 2),
    bat(655, 14, 1.1, -12),
    bat(709, 50, 0.8, 10),
    bat(635, 46, 0.65, 4),
    web(790, 0, 62),
    spider(775, 102, 4),
    ghost(ids, 'banner', 'translate(523 2) rotate(-8) scale(0.56)', true),
  );
}

/** A small ghost peeking out from behind the pointer tile. */
export function peekingGhostArt(ids: ArtIds): SVGSVGElement {
  return art('guide-ghost-peek', '-12 -12 108 124', svgEl('defs', {}, ...ghostDefs(ids, 'peek')), ghost(ids, 'peek', '', false));
}

/** Graveyard silhouettes along the bottom of the mission panel: y = 0 is the ground (472 × 56). */
export function graveyardArt(): SVGSVGElement {
  return art(
    'guide-graveyard',
    '0 -54 472 56',
    ellipse('guide-grave-fog', 235, -2, 225, 10),
    path('guide-grave', 'M0 0Q120 -14 250 -8Q360 -2 470 -12V1H0Z'),
    path('guide-grave', 'M18 -6V-22A13 13 0 0 1 44 -22V-6Z'),
    rect('guide-grave', 72, -40, 6, 34),
    rect('guide-grave', 65, -32, 20, 6),
    g(
      { transform: 'rotate(7 330 0)' },
      path('guide-grave', 'M316 -4V-26A14 14 0 0 1 344 -26V-4Z'),
      text('guide-grave-text', 330, -17, ART.gravestone, { 'text-anchor': 'middle' }),
    ),
    path('guide-grave-tree', 'M430 -8L433 -36L424 -48M432 -30L446 -44L452 -46M440 -38L444 -50M433 -36L436 -52'),
    pumpkinAt(150, -27, 32),
  );
}

/* ---- Mission diagram: the Screen in miniature, browser above and CCTV below ------------------- */

/** The first frame of the team's default zombie walk, or its placeholder while the art is missing. */
function zombieFrameUrl(): string {
  return buildManifest(SPRITE_MODULES).manifest['default']?.walk?.[0] ?? placeholderFrames('default', 'walk')[0]!;
}
const zombieImage = (href: string, x: number, y: number, h: number, extra: Attrs = {}): SVGImageElement =>
  svgEl('image', { href, x, y, width: (h * 80) / 95, height: h, ...extra });

/** The placeholder modem (src/render/sprites/placeholder.ts), 96 × 64. */
function modem(transform: string): SVGGElement {
  return g(
    { transform },
    rect('guide-modem-shade', 11.5, 57.6, 9.6, 6.4),
    rect('guide-modem-shade', 74.9, 57.6, 9.6, 6.4),
    rect('guide-modem-case', 3.84, 26.9, 88.3, 32, { rx: 3.8 }),
    rect('guide-modem-top', 3.84, 26.9, 88.3, 5.1, { rx: 3.8 }),
    rect('guide-modem-shade', 9.6, 38.4, 76.8, 12.8, { rx: 1.9 }),
    circle('guide-lamp-on', 28.8, 44.8, 2.4),
    circle('guide-lamp-off', 40.3, 44.8, 2.4),
    circle('guide-lamp-on', 51.8, 44.8, 2.4),
  );
}
function manhole(transform: string): SVGGElement {
  return g(
    { transform },
    ellipse('guide-manhole-hole', 44, 18.7, 41.4, 5.3),
    ellipse('guide-manhole-lid', 44, 15.8, 39.6, 5.8),
    ellipse('guide-manhole-ring', 44, 15.8, 29.9, 3.8),
    ellipse('guide-manhole-lid', 44, 15.4, 26.4, 2.9),
  );
}
const motionBox = (x: number, y: number, w: number, h: number, k = 5): SVGPathElement =>
  path(
    'guide-motion',
    `M${x} ${y + k}V${y}H${x + k}M${x + w - k} ${y}H${x + w}V${y + k}M${x + w} ${y + h - k}V${y + h}H${x + w - k}M${x + k} ${y + h}H${x}V${y + h - k}`,
  );

/** 248 × 156 with the bezel; the glass is 232 × 142 with the browser in the top 74 px. */
export function missionDiagramArt(ids: ArtIds): SVGSVGElement {
  const zombie = zombieFrameUrl();
  const glass = svgEl(
    'svg',
    { x: 0, y: 0, width: 232, height: 142, viewBox: '0 0 232 142' },
    // Browser front.
    rect('guide-dg-chrome', 0, 0, 232, 74),
    rect('guide-dg-titlebar', 0, 0, 232, 8, { fill: url(ids, 'titlebar') }),
    rect('guide-dg-field', 30, 10, 198, 5),
    rect('guide-dg-field', 2, 17, 228, 55),
    rect('guide-dg-ink', 8, 22, 74, 4),
    rect('guide-dg-line', 8, 29, 104, 2),
    rect('guide-dg-line', 8, 33, 88, 2),
    rect('guide-dg-field guide-dg-framed', 8, 39, 64, 6),
    rect('guide-dg-bar', 9.5, 40.5, 38, 3),
    rect('guide-dg-fake', 40, 49, 56, 15),
    text('guide-dg-fake-text', 68, 59, ART.fakeButton, { 'text-anchor': 'middle' }),
    rect('guide-dg-chrome guide-dg-ad-frame', 128, 22, 88, 46),
    rect('guide-dg-titlebar', 130, 24, 84, 7, { fill: url(ids, 'titlebar') }),
    rect('guide-dg-chrome', 206, 25, 7, 5),
    path('guide-dg-close', 'M208 26L211 29M211 26L208 29'),
    rect('guide-dg-ad', 131, 33, 82, 32),
    text('guide-dg-ad-headline', 172, 46, ART.adHeadline, { 'text-anchor': 'middle' }),
    text('guide-dg-ad-small', 172, 58, ART.adSmall, { 'text-anchor': 'middle' }),
    // CCTV front.
    rect('guide-dg-dock-edge', 0, 74, 232, 2),
    rect('guide-dg-cctv', 0, 76, 232, 66, { fill: url(ids, 'cctv') }),
    rect('guide-dg-ground', 0, 128, 232, 14),
    rect('guide-dg-ground-edge', 0, 128, 232, 1),
    path('guide-dg-cable', 'M38 130.5H214'),
    modem('translate(3 104) scale(0.42)'),
    pumpkinAt(60, 113, 21),
    zombieImage(zombie, 98, 97, 34),
    zombieImage(zombie, 150, 102, 29, { class: 'guide-dg-zombie-far' }),
    motionBox(95, 95, 34, 37),
    manhole('translate(184 119) scale(0.46)'),
    rect('guide-dg-scanlines', 0, 76, 232, 66, { fill: url(ids, 'scan') }),
    text('guide-dg-osd', 5, 87, ART.camera),
    circle('guide-dg-rec', 203, 83.5, 2.4),
    text('guide-dg-osd guide-dg-rec', 227, 87, ART.rec, { 'text-anchor': 'end' }),
    ellipse('guide-dg-ring', 23, 121, 22, 13),
    text('guide-dg-modem-label', 23, 104, ART.modem, { 'text-anchor': 'middle' }),
    path('guide-dg-arrow', 'M90 113H56M62 109L56 113L62 117'),
  );
  return art(
    'guide-diagram',
    '-8 -6 248 156',
    svgEl('defs', {},
      gradient('linearGradient', id(ids, 'titlebar'), { x1: 0, y1: 0, x2: 1, y2: 0 }, [
        [0, 'guide-dg-titlebar-from'],
        [1, 'guide-dg-titlebar-to'],
      ]),
      gradient('linearGradient', id(ids, 'cctv'), { x1: 0, y1: 0, x2: 0, y2: 1 }, [
        [0, 'guide-dg-cctv-top'],
        [1, 'guide-dg-cctv-bottom'],
      ]),
      svgEl('pattern', { id: id(ids, 'scan'), width: 4, height: 3, patternUnits: 'userSpaceOnUse' },
        rect('guide-dg-scanline', 0, 0, 4, 1)),
    ),
    rect('guide-dg-bezel', -8, -6, 248, 156, { rx: 6 }),
    rect('guide-dg-glass', -1, -1, 234, 144),
    glass,
    rect('guide-dg-highlight', -2.5, 72.5, 237, 72),
  );
}

/* ---- Zombie peeking past the window's right edge --------------------------------------------- */

/** A front-facing default zombie, about 120 × 128; its pupils look left, at the guide. */
export function zombieFaceArt(ids: ArtIds): SVGSVGElement {
  return art(
    'guide-zombie',
    '-2 -8 124 140',
    svgEl('defs', {},
      gradient('linearGradient', id(ids, 'spike'), { x1: 0, y1: 0, x2: 0, y2: 1 }, [
        [0, 'guide-zombie-spike-light'],
        [1, 'guide-zombie-spike-dark'],
      ]),
      gradient('radialGradient', id(ids, 'hood'), { cx: '40%', cy: '25%', r: '80%' }, [
        [0, 'guide-zombie-hood-light'],
        [0.55, 'guide-zombie-hood'],
        [1, 'guide-zombie-hood-dark'],
      ]),
      skinGradient(ids),
      gradient('radialGradient', id(ids, 'eye'), { cx: '40%', cy: '35%', r: '70%' }, [
        [0, 'guide-zombie-eye-white'],
        [0.6, 'guide-zombie-eye'],
        [1, 'guide-zombie-eye-shade'],
      ]),
    ),
    path('guide-zombie-fill', 'M50 16Q40 8 38 -2Q49 3 56 13Z', { fill: url(ids, 'spike') }),
    path('guide-zombie-fill', 'M58 13Q55 3 60 -5Q66 3 65 13Z', { fill: url(ids, 'spike') }),
    path('guide-zombie-fill', 'M68 14Q72 4 82 0Q80 10 73 17Z', { fill: url(ids, 'spike') }),
    path('guide-zombie-fill', 'M8 74Q4 18 60 12Q116 18 112 74Q110 114 60 128Q10 114 8 74Z', { fill: url(ids, 'hood') }),
    path('guide-zombie-hood-inside', 'M22 70Q24 32 60 28Q96 32 98 70Q98 106 60 118Q22 106 22 70Z'),
    path('guide-zombie-fill', 'M28 70Q30 38 60 35Q90 38 92 70Q92 100 60 112Q28 100 28 70Z', { fill: url(ids, 'skin') }),
    path('guide-zombie-jaw', 'M34 92Q46 106 60 107'),
    path('guide-zombie-stitches', 'M80 73L86 95M78.5 77L85 76M80 83L86.5 82M81.5 89L88 88'),
    path('guide-zombie-brow', 'M34 52Q42 47 53 54'),
    path('guide-zombie-brow', 'M66 50Q76 42 88 48'),
    ellipse('guide-zombie-eyeball', 44, 64, 10, 11, { fill: url(ids, 'eye') }),
    ellipse('guide-zombie-eyeball', 76, 62, 12.5, 13.5, { fill: url(ids, 'eye') }),
    path('guide-zombie-veins', 'M86.5 57L82 60M87.5 66L83 65M84 71L81 68'),
    circle('guide-zombie-pupil', 40, 66, 3.6),
    circle('guide-zombie-glint', 40.8, 65, 1.1),
    circle('guide-zombie-pupil', 70, 64, 4.4),
    circle('guide-zombie-glint', 71, 62.8, 1.3),
    path('guide-zombie-nose', 'M57 78Q58 82 56 84M63 78Q62 82 64 84'),
    path('guide-zombie-mouth', 'M42 90Q60 86 80 90Q77 104 60 105Q45 103 42 90Z'),
    path('guide-zombie-tongue', 'M46 98Q60 102 74 97'),
    path('guide-zombie-tooth', 'M47 90L50 95L53 89.3ZM56 88.6L59 94L62 88.4ZM66 88.6L69 93L72 89.3ZM62 104.6L64.5 100L67 104.2Z'),
  );
}
function skinGradient(ids: ArtIds): SVGElement {
  return gradient('radialGradient', id(ids, 'skin'), { cx: '40%', cy: '35%', r: '75%' }, [
    [0, 'guide-zombie-skin-light'],
    [0.6, 'guide-zombie-skin'],
    [1, 'guide-zombie-skin-dark'],
  ]);
}
/** One hand at y: palm outside the edge (x > 0), four fingers curled over the frame (x < 0). */
function hand(ids: ArtIds, y: number): SVGGElement {
  const parts: SVGElement[] = [rect('guide-zombie-palm', 2, y - 3, 26, 38, { rx: 11, fill: url(ids, 'hand-skin') })];
  for (let i = 0; i < 4; i++) {
    const fy = y + i * 8;
    const len = i === 0 || i === 3 ? 19 : 23;
    parts.push(rect('guide-zombie-finger', 8 - len, fy, len + 6, 7.4, { rx: 3.7 }));
    parts.push(rect('guide-zombie-nail', 9 - len, fy + 1.4, 4.6, 4.6, { rx: 2 }));
  }
  return g({}, ...parts);
}
/** Both hands gripping the window's right edge; x = 0 is the edge (46 × 206). */
export function zombieHandsArt(ids: ArtIds): SVGSVGElement {
  const skin = skinGradient(ids);
  skin.setAttribute('id', id(ids, 'hand-skin'));
  return art('guide-hands', '-16 -4 46 206', svgEl('defs', {}, skin), hand(ids, 0), hand(ids, 166));
}

/* ---- Weapon icons (the placeholder weapon shapes, src/render/sprites/placeholder.ts) ----------- */

const WEAPON_VIEWBOX: Readonly<Record<WeaponId, string>> = {
  hammer: '0 0 40 40',
  saw: '1 5 46 36',
  flamethrower: '1 8 68 28',
  machineGun: '2 3 70 24',
};
function weaponShapes(weapon: WeaponId): SVGElement[] {
  switch (weapon) {
    case 'hammer':
      return [
        g(
          { transform: 'rotate(-28 20 20)' },
          rect('guide-hammer-handle', 18, 12, 4, 24.8),
          rect('guide-hammer-grip', 17.6, 29.6, 4.8, 7.2, { rx: 0.8 }),
          rect('guide-metal', 8, 4.8, 24, 8.8, { rx: 1.6 }),
          rect('guide-hammer-grip', 8, 4.8, 3.2, 8.8),
        ),
      ];
    case 'saw':
      return [
        rect('guide-saw-dark', 26.4, 18, 19.2, 8, { rx: 1.9 }),
        rect('guide-saw-body', 33.6, 24, 5.8, 15.2),
        rect('guide-metal', 3.8, 8.5, 23, 23, { rx: 2.9, transform: 'rotate(15 15.36 20)' }),
        rect('guide-metal', 3.8, 8.5, 23, 23, { rx: 2.9, transform: 'rotate(60 15.36 20)' }),
        circle('guide-saw-blade', 15.36, 20, 11.5),
        circle('guide-saw-dark', 15.36, 20, 2.9),
      ];
    case 'flamethrower':
      return [
        path('guide-flame', 'M47 19.4Q56 10 67 14Q61 18 68 21Q58 29 47 19.4Z'),
        path('guide-flame-core', 'M48 19.4Q55 15 61 17Q57 19 61 21Q55 24 48 19.4Z'),
        rect('guide-flamer-tank', 2.24, 10.8, 16.8, 19.8, { rx: 3.4 }),
        rect('guide-metal', 16.8, 16.2, 28, 6.5),
        rect('guide-flamer-dark', 22.4, 21.6, 5.6, 13.7),
        circle('guide-flamer-pilot', 49.3, 19.4, 4),
      ];
    case 'machineGun':
      return [
        rect('guide-gun-dark', 3.2, 7.84, 10.9, 8.4, { rx: 1.9 }),
        rect('guide-gun-body', 12.8, 6.16, 23, 8.4, { rx: 1.3 }),
        rect('guide-gun-dark', 16.6, 14, 6.4, 11.8, { rx: 1.3 }),
        rect('guide-metal', 25.6, 14, 7.7, 9.5, { rx: 0.6 }),
        rect('guide-metal', 35.2, 8.12, 23, 3.9),
        rect('guide-gun-dark', 35.2, 5.04, 12.8, 2.24),
        rect('guide-gun-dark', 57.6, 7, 5.1, 6.2, { rx: 0.6 }),
        svgEl('polygon', { class: 'guide-muzzle', points: '63,10 67,6.5 66.5,9 71,10 66.5,11 67,13.5' }),
      ];
  }
}
export function weaponIconArt(weapon: WeaponId): SVGSVGElement {
  const icon = art('guide-weapon-icon', WEAPON_VIEWBOX[weapon], ...weaponShapes(weapon));
  icon.dataset.weapon = weapon;
  return icon;
}

/* ---- Small icons ------------------------------------------------------------------------------ */

/** The dropped data packet (the placeholder `drop` sprite), 20 × 20. */
export function kbPacketArt(): SVGSVGElement {
  return art(
    'guide-kb-icon',
    '0 0 20 20',
    rect('guide-kb', 1.6, 1.6, 16.8, 16.8, { rx: 1.6 }),
    rect('guide-kb-light', 5, 2.4, 10, 6),
    rect('guide-kb-dark', 5, 12, 10, 6),
  );
}

/** A two-button mouse with the right button lit (50 × 66). */
export function mouseArt(): SVGSVGElement {
  return art(
    'guide-mouse',
    '-2 -14 50 66',
    path('guide-mouse-cord', 'M17 0C17 -6 22 -7 23 -12'),
    rect('guide-mouse-body', 0, 0, 34, 50, { rx: 16 }),
    path('guide-mouse-lit', 'M17 0.8A16 16 0 0 1 33.2 16.5V20H17Z'),
    path('guide-mouse-split', 'M17 0.8V20M0.8 20H33.2'),
    path('guide-mouse-rays', 'M38 2L43 -2M39 9H45M37 -4L39 -9'),
  );
}

/** The small arrow between the steps (27 × 18). */
export function stepArrowArt(): SVGSVGElement {
  return art('guide-step-arrow', '-2 -9 27 18', path('guide-step-arrow-line', 'M0 0H22M15 -7L22 0L15 7'));
}

/** A Phantom 98 close button with the mouse pointer on it, for the white tile (56 × 56). */
export function pointerArt(): SVGSVGElement {
  return art(
    'guide-pointer',
    '0 0 56 56',
    rect('guide-close-face', 6, 8, 24, 20),
    path('guide-bevel-light', 'M6.5 27.5V8.5H29.5'),
    path('guide-bevel-darkest', 'M6.5 27.5H29.5V8.5'),
    path('guide-bevel-lightest', 'M7.5 26.5V9.5H28.5'),
    path('guide-bevel-dark', 'M7.5 26.5H28.5V9.5'),
    path('guide-close-x', 'M13 13.5L23 22.5M23 13.5L13 22.5'),
    path('guide-pointer-arrow', 'M0 0V16L4 12L7 19L9.5 18L6.5 11H11.5Z', { transform: 'translate(25 23) scale(1.7)' }),
  );
}

/** The chunky arrow pointing right at the "Let's roll" button, in the win lettering style (84 × 52). */
const GO_ARROW = 'M0 -9H44V-21L76 0L44 21V9H0Z';
export function goArrowArt(): SVGSVGElement {
  return art(
    'guide-go',
    '-2 -24 84 52',
    path('guide-go-ink', GO_ARROW, { transform: 'translate(3 3)' }),
    path('guide-go-deep', GO_ARROW, { transform: 'translate(1.5 1.5)' }),
    path('guide-go-face', GO_ARROW),
    path('guide-go-shine', 'M6 -4H46'),
  );
}

/** The jack-o'-lantern (Result_Screen art), for the title bar and the footer. */
export function guidePumpkinArt(): SVGSVGElement {
  return pumpkinArt();
}
