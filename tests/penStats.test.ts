import { describe, expect, it } from 'vitest';
import { anglesFromTilt, directionDegrees, PenStats, tiltDegrees } from '../src/ui/check/penStats';

const upright = Math.PI / 2;
const point = (time: number, altitude = upright, azimuth = 0) => ({ time, altitude, azimuth });

describe('PenStats', () => {
  it('counts points and events per second only while drawing', () => {
    const stats = new PenStats();
    stats.begin(point(0));
    // 60 batches of 4 points over one second
    for (let i = 1; i <= 60; i++) {
      const end = (i * 1000) / 60;
      stats.add([0, 1, 2, 3].map((n) => point(end - (3 - n) * 4)));
    }
    stats.end();
    // A long pause must not lower the rate.
    stats.begin(point(60_000));
    stats.end();
    expect(stats.summary()).toMatchObject({
      strokes: 2,
      points: 240,
      pointsPerSecond: 240,
      eventsPerSecond: 60,
    });
  });

  it('reports the tilt range in degrees from upright', () => {
    const stats = new PenStats();
    expect(stats.summary().tilt).toBeNull();
    stats.begin(point(0, upright));
    stats.add([point(10, Math.PI / 6)]);
    expect(stats.summary().tilt).toEqual({ min: 0, max: 60 });
  });

  it('separates touches during a stroke from other touches', () => {
    const stats = new PenStats();
    stats.touch();
    stats.begin(point(0));
    stats.touch();
    stats.touch();
    stats.end(true);
    expect(stats.summary()).toMatchObject({
      touchesDuringStroke: 2,
      touchesOutsideStroke: 1,
      cancelled: 1,
    });
  });

  it('stays valid when a stroke has no length in time', () => {
    const stats = new PenStats();
    stats.begin(point(5));
    stats.add([point(5)]);
    expect(stats.summary().pointsPerSecond).toBe(0);
  });
});

describe('angles', () => {
  it('converts tiltX and tiltY', () => {
    expect(anglesFromTilt(0, 0).altitude).toBeCloseTo(upright);
    const right = anglesFromTilt(30, 0);
    expect(tiltDegrees(right.altitude)).toBeCloseTo(30);
    expect(directionDegrees(right.azimuth)).toBe(0);
    expect(directionDegrees(anglesFromTilt(0, -30).azimuth)).toBe(270);
  });

  it('keeps a direction just under a full turn within 0 to 359', () => {
    expect(directionDegrees(2 * Math.PI - 0.001)).toBe(0);
  });
});
