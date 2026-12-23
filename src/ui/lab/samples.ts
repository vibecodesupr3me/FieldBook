// Turns Pencil positions into what the engine wants to know. No browser code
// here, so it can be tested on its own.
import type { PenSample } from '../../engine';
import { tiltDegrees } from '../check/penStats';

/** The flattest the Pencil can lie on the Duo, measured in Phase 0. */
const flattest = 74;
/** A finger or a mouse paints as if the Pencil leaned halfway. */
export const mediumTilt = 0.5;

export const tiltFrom = (altitude: number) =>
  Math.min(1, Math.max(0, tiltDegrees(altitude) / flattest));

export interface RawPoint {
  x: number;
  y: number;
  time: number;
  tilt: number;
  azimuth: number;
}

/** One stroke's worth. Adds the speed, smoothed because single points are jumpy. */
export class SampleMaker {
  private last: RawPoint | null = null;
  private start = 0;
  private speed = 0;

  next(point: RawPoint): PenSample {
    const { last } = this;
    if (!last) this.start = point.time;
    else {
      const passed = point.time - last.time;
      if (passed > 0) {
        const now = (Math.hypot(point.x - last.x, point.y - last.y) / passed) * 1000;
        this.speed += (now - this.speed) * (1 - Math.exp(-passed / 40));
      }
    }
    // Points sharing a time are kept for their distance, measured from the older one.
    if (!last || point.time > last.time) this.last = point;
    const { x, y, tilt, azimuth, time } = point;
    return { x, y, tilt, azimuth, speed: this.speed, time: time - this.start };
  }
}
