/**
 * The witch's cauldron on the lose banner of the Result_Screen: original art, drawn for this game.
 * A black iron pot of bubbling green brew over a log fire, with the modem's coiled beige phone
 * cord running in from the right, over the rim and into the brew.
 *
 * Built with DOM calls from constant shapes only (no game text and no markup strings), like the
 * pumpkin. Every part carries a `cauldron-*` class, and src/styles/result.css paints and animates
 * it with `--c-cauldron-*` custom properties from theme.css, so no colour literal lives here.
 * No gradients, so no element ids and nothing to keep unique.
 *
 *   svg.result-cauldron (aria-hidden, viewBox 0 0 160 130)
 *     g.cauldron-fire > path.cauldron-flame.cauldron-flame-a|b|c + path.cauldron-flame-core × 3
 *     rect.cauldron-log × 2, path.cauldron-leg × 2
 *     path.cauldron-body, path.cauldron-shine
 *     ellipse.cauldron-brew, ellipse.cauldron-brew-shine
 *     ellipse.cauldron-rim, path.cauldron-rim-shine
 *     path.cauldron-drip × 2, circle.cauldron-drop × 2
 *     ellipse.cauldron-glow × 2
 *     circle.cauldron-froth × 4
 *     circle.cauldron-bubble.cauldron-bubble-a|b|c       rise and fade (CSS)
 *     path.cauldron-steam.cauldron-steam-a|b             drift up (CSS)
 *     path.cauldron-cord-shadow, path.cauldron-cord, ellipse.cauldron-ripple
 */
import { svgEl } from './svgEl';

/** Brew surface: where the cord must end, so it reads as sinking in. */
export const CAULDRON_BREW = Object.freeze({ cx: 80, cy: 51, rx: 43, ry: 7 });

/** A flame standing on y = 122: `w` half-width, `h` height. */
function flame(cx: number, w: number, h: number): string {
  const base = 122;
  return (
    `M${cx - w} ${base} C${cx - w} ${base - h * 0.5} ${cx - w * 0.2} ${base - h * 0.6} ${cx} ${base - h} ` +
    `C${cx + w * 0.2} ${base - h * 0.6} ${cx + w} ${base - h * 0.5} ${cx + w} ${base} Z`
  );
}

/**
 * The coiled phone cord: a helix wound around a quadratic curve from off the right edge, up over
 * the rim, down into the brew. The coil shrinks to a straight end over the last sixth, so it
 * dips into the brew cleanly. Computed once, from constants only.
 */
function coilPath(): string {
  const p0 = [168, 120] as const;
  const p1 = [150, 30] as const;
  const p2 = [110, CAULDRON_BREW.cy] as const;
  const loops = 11;
  const radius = 4.2;
  const steps = 220;
  const points: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
    const y = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
    const dx = 2 * mt * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
    const dy = 2 * mt * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const angle = 2 * Math.PI * loops * t;
    const r = radius * Math.min(1, (1 - t) * 6);
    // Normal offset makes the coil's width; the tangent offset makes it loop back on itself.
    const ox = -ty * r * Math.sin(angle) + tx * r * 0.8 * Math.cos(angle);
    const oy = tx * r * Math.sin(angle) + ty * r * 0.8 * Math.cos(angle);
    points.push(`${(x + ox).toFixed(1)} ${(y + oy).toFixed(1)}`);
  }
  return `M${points.join(' L')}`;
}

const CORD = coilPath();
const CORD_END = { x: 110, y: CAULDRON_BREW.cy };

/** A new cauldron SVG. Decorative only: hidden from assistive technology. */
export function cauldronArt(): SVGSVGElement {
  const b = CAULDRON_BREW;
  return svgEl(
    'svg',
    { class: 'result-cauldron', viewBox: '0 0 160 130', 'aria-hidden': 'true', focusable: 'false' },
    // Fire first, so the pot hides the tops of the flames and they lick out around it.
    svgEl(
      'g',
      { class: 'cauldron-fire' },
      svgEl('path', { class: 'cauldron-flame cauldron-flame-a', d: flame(56, 9, 24) }),
      svgEl('path', { class: 'cauldron-flame cauldron-flame-b', d: flame(80, 12, 30) }),
      svgEl('path', { class: 'cauldron-flame cauldron-flame-c', d: flame(104, 9, 24) }),
      svgEl('path', { class: 'cauldron-flame-core', d: flame(56, 4.5, 14) }),
      svgEl('path', { class: 'cauldron-flame-core', d: flame(80, 6, 18) }),
      svgEl('path', { class: 'cauldron-flame-core', d: flame(104, 4.5, 14) }),
    ),
    svgEl('rect', { class: 'cauldron-log', x: 42, y: 117, width: 76, height: 7, rx: 3.5, transform: 'rotate(-7 80 120.5)' }),
    svgEl('rect', { class: 'cauldron-log', x: 42, y: 117, width: 76, height: 7, rx: 3.5, transform: 'rotate(7 80 120.5)' }),
    svgEl('path', { class: 'cauldron-leg', d: 'M54 104 L47 122 L56 122 L61 107 Z' }),
    svgEl('path', { class: 'cauldron-leg', d: 'M106 104 L113 122 L104 122 L99 107 Z' }),
    // The pot, its brew and the rim on top of the brew's edge.
    svgEl('path', { class: 'cauldron-body', d: 'M36 52 C24 72 28 100 52 109 C68 115 92 115 108 109 C132 100 136 72 124 52 Z' }),
    svgEl('path', { class: 'cauldron-shine', d: 'M44 64 C39 77 42 91 53 100' }),
    svgEl('ellipse', { class: 'cauldron-brew', cx: b.cx, cy: b.cy, rx: b.rx, ry: b.ry }),
    svgEl('ellipse', { class: 'cauldron-brew-shine', cx: 72, cy: 50, rx: 24, ry: 3 }),
    svgEl('ellipse', { class: 'cauldron-rim', cx: b.cx, cy: b.cy, rx: 46, ry: 9 }),
    svgEl('path', { class: 'cauldron-rim-shine', d: 'M40 48 C56 41.5 104 41.5 120 48' }),
    // Brew slopping over the rim.
    svgEl('path', { class: 'cauldron-drip', d: 'M45 56 C45 63 44 68 47.5 72 C51 68 50 63 50 57 Z' }),
    svgEl('path', { class: 'cauldron-drip', d: 'M113 57 C113 61 112 64 114.5 67 C117 64 116.5 61 116.5 56 Z' }),
    svgEl('circle', { class: 'cauldron-drop', cx: 47.5, cy: 77, r: 1.8 }),
    svgEl('circle', { class: 'cauldron-drop', cx: 114.5, cy: 71, r: 1.3 }),
    // Green light thrown up from the brew.
    svgEl('ellipse', { class: 'cauldron-glow', cx: 80, cy: 44, rx: 42, ry: 15 }),
    svgEl('ellipse', { class: 'cauldron-glow', cx: 80, cy: 47, rx: 28, ry: 8 }),
    svgEl('circle', { class: 'cauldron-froth', cx: 58, cy: 49.5, r: 3 }),
    svgEl('circle', { class: 'cauldron-froth', cx: 72, cy: 47.5, r: 4 }),
    svgEl('circle', { class: 'cauldron-froth', cx: 88, cy: 50, r: 3 }),
    svgEl('circle', { class: 'cauldron-froth', cx: 100, cy: 48, r: 3.5 }),
    svgEl('circle', { class: 'cauldron-bubble cauldron-bubble-a', cx: 66, cy: 46, r: 2.5 }),
    svgEl('circle', { class: 'cauldron-bubble cauldron-bubble-b', cx: 84, cy: 45, r: 3.5 }),
    svgEl('circle', { class: 'cauldron-bubble cauldron-bubble-c', cx: 96, cy: 47, r: 2 }),
    svgEl('path', { class: 'cauldron-steam cauldron-steam-a', d: 'M68 38 C62 30 74 24 68 14' }),
    svgEl('path', { class: 'cauldron-steam cauldron-steam-b', d: 'M90 36 C96 28 84 22 92 10' }),
    // The phone cord last: it lies over the rim and ends in a ripple on the brew.
    svgEl('path', { class: 'cauldron-cord-shadow', d: CORD }),
    svgEl('path', { class: 'cauldron-cord', d: CORD }),
    svgEl('ellipse', { class: 'cauldron-ripple', cx: CORD_END.x, cy: CORD_END.y, rx: 6, ry: 1.8 }),
  );
}
