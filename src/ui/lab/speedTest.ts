import type { WatercolorEngine } from '../../engine';
import type { Size } from '../../platform';
import { FrameMeter, type FrameSummary } from './frameMeter';

export interface SpeedResult {
  wholePageWet: FrameSummary | null;
  /** Most steps of water the phone managed in one frame; painting needs one. */
  stepsInOneFrame: number;
}

const pause = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Floods the page, watches it run for six seconds, then clears it. */
export async function runSpeedTest(engine: WatercolorEngine, page: Size): Promise<SpeedResult> {
  const at = (x: number, y: number) => ({ x, y, tilt: 1, azimuth: 0, speed: 0, time: 0 });
  engine.clear();
  engine.beginStroke(
    { tool: 'brush', size: page.height * 1.6, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 0.4 },
    at(-page.width / 2, 0),
  );
  engine.addSamples([at(0, 0), at(page.width / 2, 0)]);
  engine.endStroke();
  await pause(500);

  const meter = new FrameMeter();
  await new Promise<void>((resolve) => {
    const start = performance.now();
    const frame = (time: number) => {
      meter.frame(time);
      if (time - start < 4000) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
  const stepsInOneFrame = await engine.fastForward(400);
  engine.clear();
  return { wholePageWet: meter.summary(), stepsInOneFrame };
}
