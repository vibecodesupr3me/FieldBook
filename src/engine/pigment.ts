// Kubelka-Munk: paint absorbs some light (K) and scatters some back (S).
// Adding these up, instead of colors, is what makes blue and yellow green.
import type { Paint } from './paints';

export type Rgb = [number, number, number];

export const toLinear = (value: number) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

export const toScreen = (v: number) =>
  Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/** K and S for one coat, from how it looks on white and on black paper. */
export function absorbAndScatter({ color, cover }: Paint): { k: Rgb; s: Rgb } {
  const each = color.map((value) => {
    const onWhite = Math.min(0.97, Math.max(0.01, toLinear(value)));
    const onBlack = onWhite * (0.01 + cover * 0.25);
    const a = 0.5 * (onWhite + (onBlack - onWhite + 1) / onBlack);
    const b = Math.sqrt(a * a - 1);
    const x = (b * b - (a - onWhite) * (a - 1)) / (b * (1 - onWhite));
    const s = (0.5 * Math.log((x + 1) / (x - 1))) / b;
    return { k: s * (a - 1), s };
  });
  return { k: each.map((v) => v.k) as Rgb, s: each.map((v) => v.s) as Rgb };
}

/** Light coming back from a layer (K and S already added up) over what is below. */
export function layerOver(k: Rgb, s: Rgb, below: Rgb): Rgb {
  return below.map((under, i) => {
    const scatter = Math.max(s[i]!, 1e-5);
    const a = 1 + k[i]! / scatter;
    const b = Math.sqrt(Math.max(a * a - 1, 1e-6));
    const sinh = Math.sinh(b * scatter);
    const cosh = Math.cosh(b * scatter);
    const c = a * sinh + b * cosh;
    const reflect = sinh / c;
    const through = b / c;
    return reflect + (through * through * under) / (1 - reflect * under);
  }) as Rgb;
}
