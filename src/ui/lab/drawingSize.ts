import type { Size } from '../../platform';

/**
 * Every sheet, in units. As wide as the open phone and taller than when it stands upright,
 * so opening or turning the phone only shows more of the same paper. Sheets were 678 tall
 * before version 24. Two rows of 64 more above and below let those old paintings fit in.
 */
export const page = { width: 951, height: 678 + 2 * 128 };

/** What the Duo drew at 60 frames a second in round 1: 469 x 669 at three pixels a unit. */
const proven = 469 * 669 * 9;

/**
 * Pixels per unit for the paper. The full open screen gets fewer than it could
 * show, until the Duo has proven it can take more.
 */
export function drawingRatio({ width, height }: Size, pixelRatio: number) {
  return Math.min(pixelRatio, 3, Math.sqrt(proven / Math.max(1, width * height)));
}
