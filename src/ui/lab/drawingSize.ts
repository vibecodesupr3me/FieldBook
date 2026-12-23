import type { Size } from '../../platform';

/** The sheet, in units: the open phone. */
export const page = { width: 951, height: 678 };

/** What the Duo drew at 60 frames a second in round 1: 469 x 669 at three pixels a unit. */
const proven = 469 * 669 * 9;

/**
 * Pixels per unit for the paper. The full open screen gets fewer than it could
 * show, until the Duo has proven it can take more.
 */
export function drawingRatio({ width, height }: Size, pixelRatio: number) {
  return Math.min(pixelRatio, 3, Math.sqrt(proven / Math.max(1, width * height)));
}
