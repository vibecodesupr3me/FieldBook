import type { WatercolorEngine } from '../../engine';
import type { Size } from '../../platform';
import { FrameMeter, type FrameSummary } from './frameMeter';

export interface SpeedResult {
  wholePageWet: FrameSummary | null;
  /** The same, with four times the water work: how much room is left. */
  fourTimes: FrameSummary | null;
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

  const watch = async (seconds: number, extraSteps: number) => {
    const meter = new FrameMeter();
    await new Promise<void>((resolve) => {
      const start = performance.now();
      const frame = (time: number) => {
        meter.frame(time);
        if (extraSteps) engine.advance(extraSteps);
        if (time - start < seconds * 1000) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    return meter.summary();
  };
  const wholePageWet = await watch(4, 0);
  const fourTimes = await watch(2, 3);
  engine.clear();
  return { wholePageWet, fourTimes };
}
