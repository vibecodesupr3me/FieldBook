// Copies a completely wet page off the chip, on one new sheet after another, with
// strokes in between. If the Duo minds the reading, this should show it.
import type { WatercolorEngine } from '../../engine';
import type { Size } from '../../platform';
import type { Keeper } from '../keeper';
import { makeHand } from './demos';
import { flood } from './speedTest';

export const sheets = 20;
/** Milliseconds to wait for one copy. A whole page should take a few seconds. */
const patience = 30_000;
const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** One paint from each of the three paint textures, so all seven are read. */
const everyTexture = ['violet', 'teal', 'rose'];

/** True when the whole page was copied. False when the graphics were lost or it took too long. */
export async function copyOneSheet(
  engine: WatercolorEngine,
  keeper: Keeper,
  page: Size,
  lost: () => boolean,
): Promise<boolean> {
  const hand = makeHand(engine, { x: 0, y: 0 });
  flood(engine, page, everyTexture);
  const start = performance.now();
  for (let i = 0; keeper.copies === 0; i += 1) {
    if (lost() || performance.now() - start > patience) return false;
    const y = ((i % 5) - 2) * 60;
    await hand.paint('coral', [[-120, y], [120, y + 30]], { size: 40 });
    await pause(700);
  }
  return !lost();
}
