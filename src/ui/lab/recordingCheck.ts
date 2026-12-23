import { pathOf, type Action, type Picture, type WatercolorEngine } from '../../engine';
import type { Recording } from '../keeper';

/** Of 0 to 255, how far apart the two are at most, and which share of the points differs at all. */
export interface Difference {
  most: number;
  share: number;
}

async function pointsOf(file: Blob): Promise<Uint8ClampedArray> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  image.close();
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

export async function difference(one: Blob, two: Blob): Promise<Difference> {
  const [a, b] = await Promise.all([pointsOf(one), pointsOf(two)]);
  if (a.length !== b.length) return { most: 255, share: 1 };
  let most = 0;
  let many = 0;
  for (let i = 0; i < a.length; i += 4) {
    const by = Math.max(Math.abs(a[i]! - b[i]!), Math.abs(a[i + 1]! - b[i + 1]!), Math.abs(a[i + 2]! - b[i + 2]!));
    if (by > 0) many += 1;
    most = Math.max(most, by);
  }
  return { most, share: many / (a.length / 4) };
}

/** Paints the recording on a new sheet, and compares it with the painting. */
export async function checkRecording(
  engine: WatercolorEngine,
  { sheet, actions }: Recording,
  painting: Picture,
  watch: (done: number) => void,
): Promise<Difference & { steps: number }> {
  // The paint went on drying after the last thing that was done.
  const last: Action = { kind: 'end', step: painting.step };
  const { path } = pathOf([...actions, last]);
  const steps = await engine.load({ size: sheet, state: null, pieces: [], actions: path }, watch);
  const again = await engine.exportImage({ longEdge: Math.max(painting.width, painting.height) });
  return { steps, ...(await difference(painting.file, again.file)) };
}
