import { describe, expect, it } from 'vitest';
import { paints } from '../src/engine/paints';
import { absorbAndScatter, layerOver, toScreen, type Rgb } from '../src/engine/pigment';

const white: Rgb = [1, 1, 1];
const optics = (id: string) => absorbAndScatter(paints.find((paint) => paint.id === id)!);
const add = (a: Rgb, b: Rgb) => a.map((v, i) => v + b[i]!) as Rgb;
const mix = (one: string, two: string) => {
  const a = optics(one);
  const b = optics(two);
  return layerOver(add(a.k, b.k), add(a.s, b.s), white).map(toScreen);
};

describe('paint colors', () => {
  it('one coat on white looks like the swatch', () => {
    for (const paint of paints) {
      const { k, s } = absorbAndScatter(paint);
      layerOver(k, s, white).forEach((value, i) =>
        expect(Math.abs(toScreen(value) - paint.color[i]!)).toBeLessThanOrEqual(1),
      );
    }
  });

  it('yellow and cerulean make green', () => {
    const [r, g, b] = mix('yellow', 'cerulean');
    expect(g).toBeGreaterThan(r! + 20);
    expect(g).toBeGreaterThan(b! + 20);
  });

  it('violet and yellow make something muted and darker than both', () => {
    const color = mix('violet', 'yellow');
    expect(Math.max(...color) - Math.min(...color)).toBeLessThan(90);
    expect(Math.max(...color)).toBeLessThan(155);
  });
});
