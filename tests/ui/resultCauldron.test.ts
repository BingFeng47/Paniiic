// The lose-banner cauldron (src/ui/resultCauldron.ts). The phone cord is computed, so a maths
// slip would draw nothing without failing anywhere else; these checks catch that.
import { describe, expect, it } from 'vitest';
import { CAULDRON_BREW, cauldronArt } from '../../src/ui/resultCauldron';

/** The [x, y] points of an `M x y L x y ...` polyline. */
function polyline(d: string): Array<[number, number]> {
  expect(d.startsWith('M')).toBe(true);
  return d
    .slice(1)
    .split(' L')
    .map((pair) => {
      const [x, y] = pair.split(' ').map(Number);
      return [x!, y!];
    });
}

describe('cauldronArt', () => {
  it('is decorative SVG with no text', () => {
    const svg = cauldronArt();
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(svg.getAttribute('class')).toBe('result-cauldron');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.textContent).toBe('');
  });

  it('draws the cord as finite points that end on the brew surface', () => {
    const cord = cauldronArt().querySelector('.cauldron-cord');
    const points = polyline(cord?.getAttribute('d') ?? '');
    expect(points.length).toBeGreaterThan(100);
    for (const [x, y] of points) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    }
    const [ex, ey] = points[points.length - 1]!;
    const { cx, cy, rx, ry } = CAULDRON_BREW;
    expect(((ex - cx) / rx) ** 2 + ((ey - cy) / ry) ** 2).toBeLessThan(1);
  });

  it('gives the cord shadow the same path as the cord', () => {
    const svg = cauldronArt();
    const cord = svg.querySelector('.cauldron-cord')?.getAttribute('d');
    expect(cord).toBeTruthy();
    expect(svg.querySelector('.cauldron-cord-shadow')?.getAttribute('d')).toBe(cord);
  });
});
