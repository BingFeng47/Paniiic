/**
 * The jack-o'-lantern on the win banner of the Result_Screen: original art, drawn for this game.
 *
 * Built with DOM calls from constant shapes only (no game text and no markup strings), like the
 * Hint_View tail. Every part carries a `pumpkin-*` class, and src/styles/result.css paints it
 * with `--c-pumpkin-*` custom properties from theme.css, so no colour literal lives here.
 *
 *   svg.result-pumpkin (aria-hidden, viewBox 0 0 160 120)
 *     defs > radialGradient#<glow id> > stop.pumpkin-glow-core + stop.pumpkin-glow-mid + stop.pumpkin-glow-edge
 *     path.pumpkin-leaf-autumn, path.pumpkin-vein-autumn     maple leaf behind the left side
 *     path.pumpkin-vine × 2                                  curls, bottom left and top right
 *     ellipse.pumpkin-rib-outer × 2, .pumpkin-rib-mid × 2, .pumpkin-rib-centre
 *     ellipse.pumpkin-glow                                   candle light, fill = the gradient
 *     ellipse.pumpkin-shine
 *     path.pumpkin-stem, path.pumpkin-leaf, path.pumpkin-vein
 *     g.pumpkin-face > path.pumpkin-lit × 3 (lower rims) + path.pumpkin-hole × 3 (eyes, grin)
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

/** A three-lobed leaf pointing up, stem end at (0, 0), about 32 × 24 units. */
const LEAF = 'M0 0 C-4 -2 -12 -2 -16 -8 C-11 -9 -9 -12 -10 -18 C-5 -15 -3 -17 0 -24 C3 -17 5 -15 10 -18 C9 -12 11 -9 16 -8 C12 -2 4 -2 0 0 Z';
const LEAF_VEINS = 'M0 0 L0 -20 M0 -7 L-10 -13 M0 -7 L10 -13';

/** Happy, arched eyes and a grin with one top and one bottom tooth left uncut. */
const LEFT_EYE = 'M57 63 Q66 48 75 63 Q66 57 57 63 Z';
const RIGHT_EYE = 'M85 63 Q94 48 103 63 Q94 57 85 63 Z';
const GRIN =
  'M50 72 C56 76.5 64 78.5 72 79 L72 87 L81 87 L81 79 C90 78.5 102 76.5 110 72 ' +
  'C106 92 94 101 87 101.6 L87 94 L79 94 L79 102 C66 102 54 92 50 72 Z';
const FACE_HOLES = [LEFT_EYE, RIGHT_EYE, GRIN] as const;

/** Gradient ids must be unique in the document, and the screen may hold more than one pumpkin. */
let nextId = 0;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string | number>>,
  ...children: SVGElement[]
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  for (const child of children) el.appendChild(child);
  return el;
}

const rib = (className: string, cx: number, rx: number, ry: number): SVGEllipseElement =>
  svgEl('ellipse', { class: className, cx, cy: 72, rx, ry });

/** A new jack-o'-lantern SVG. Decorative only: hidden from assistive technology. */
export function pumpkinArt(): SVGSVGElement {
  const glowId = `result-pumpkin-glow-${nextId++}`;
  return svgEl(
    'svg',
    { class: 'result-pumpkin', viewBox: '0 0 160 120', 'aria-hidden': 'true', focusable: 'false' },
    svgEl(
      'defs',
      {},
      svgEl(
        'radialGradient',
        { id: glowId, cx: '50%', cy: '55%', r: '50%' },
        svgEl('stop', { class: 'pumpkin-glow-core', offset: '0' }),
        svgEl('stop', { class: 'pumpkin-glow-mid', offset: '0.55' }),
        svgEl('stop', { class: 'pumpkin-glow-edge', offset: '1' }),
      ),
    ),
    // Autumn leaf tucked behind the left side, and two vine curls.
    svgEl('path', { class: 'pumpkin-leaf-autumn', d: LEAF, transform: 'translate(36 66) rotate(-58) scale(1.35)' }),
    svgEl('path', { class: 'pumpkin-vein-autumn', d: LEAF_VEINS, transform: 'translate(36 66) rotate(-58) scale(1.35)' }),
    svgEl('path', { class: 'pumpkin-vine', d: 'M36 94 C26 98 19 105 25 110 C31 114 35 106 30 104 C27 103 25 106 27 107' }),
    svgEl('path', { class: 'pumpkin-vine', d: 'M88 32 C98 23 113 22 120 29 C126 36 118 43 113 37 C110 33 115 29 118 32' }),
    // Body: back ribs first, the lit centre rib last.
    rib('pumpkin-rib-outer', 50, 28, 35),
    rib('pumpkin-rib-outer', 110, 28, 35),
    rib('pumpkin-rib-mid', 64, 26, 37),
    rib('pumpkin-rib-mid', 96, 26, 37),
    rib('pumpkin-rib-centre', 80, 23, 38),
    svgEl('ellipse', { class: 'pumpkin-glow', cx: 80, cy: 76, rx: 44, ry: 32, fill: `url(#${glowId})` }),
    svgEl('ellipse', { class: 'pumpkin-shine', cx: 69, cy: 47, rx: 7, ry: 3, transform: 'rotate(-18 69 47)' }),
    // Stem and its leaf.
    svgEl('path', { class: 'pumpkin-stem', d: 'M74 38 C73 29 77 21 86 14 L92 19 C85 25 83 31 84 38 Z' }),
    svgEl('path', { class: 'pumpkin-leaf', d: LEAF, transform: 'translate(72 34) rotate(-62)' }),
    svgEl('path', { class: 'pumpkin-vein', d: LEAF_VEINS, transform: 'translate(72 34) rotate(-62)' }),
    // Face: a lit copy shifted down gives each hole a candle-lit lower rim.
    svgEl(
      'g',
      { class: 'pumpkin-face' },
      ...FACE_HOLES.map((d) => svgEl('path', { class: 'pumpkin-lit', d, transform: 'translate(0 2)' })),
      ...FACE_HOLES.map((d) => svgEl('path', { class: 'pumpkin-hole', d })),
    ),
  );
}
