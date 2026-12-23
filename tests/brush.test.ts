import { describe, expect, it } from 'vitest';
import { BrushStroke } from '../src/engine/brush';
import type { BrushState, PenSample } from '../src/engine/types';
import { SampleMaker, tiltFrom } from '../src/ui/lab/samples';

const tuning = { edge: 0.5, grain: 1, relief: 1, wetShows: 1, tiltWidth: 1, drySpeed: 1000 };
const brush: BrushState = {
  tool: 'brush',
  size: 60,
  mix: [{ paintId: 'teal', amount: 1 }],
  water: 0.7,
  load: 0.6,
};
const at = (x: number, more: Partial<PenSample> = {}): PenSample => ({
  x, y: 0, tilt: 0.5, azimuth: 0, speed: 100, time: 0, ...more,
});
const first = (sample: PenSample, state = brush) => new BrushStroke(state, tuning).add(sample)[0]![1];

describe('the brush', () => {
  it('is a fine line upright and a wide wash leaning over', () => {
    expect(first(at(0, { tilt: 0 })).radius).toBeLessThan(5);
    expect(first(at(0, { tilt: 1 })).radius).toBeCloseTo(30);
  });

  it('goes dry when moving fast', () => {
    expect(first(at(0)).dry).toBe(0);
    expect(first(at(0, { speed: 4000 })).dry).toBe(1);
  });

  it('runs out of paint and water along the way', () => {
    const stroke = new BrushStroke(brush, tuning);
    const start = stroke.add(at(0))[0]![1];
    const end = stroke.add(at(3000))[0]![1];
    expect(end.paint).toBeLessThan(start.paint);
    expect(end.water).toBeLessThan(start.water);
  });

  it('carries no paint with the water tool, and skips points that hardly move', () => {
    expect(first(at(0), { ...brush, tool: 'water', mix: [] }).paint).toBe(0);
    const stroke = new BrushStroke(brush, tuning);
    stroke.add(at(0));
    expect(stroke.add(at(0.1))).toEqual([]);
  });
});

describe('spatter', () => {
  it('lands around the Pencil, and in the same places for the same stroke', () => {
    const drops = (seed: number) => {
      const stroke = new BrushStroke({ ...brush, tool: 'spatter' }, tuning, seed);
      return [0, 50, 100].flatMap((x) => stroke.add(at(x)));
    };
    expect(drops(3)).toEqual(drops(3));
    expect(drops(3)).not.toEqual(drops(4));
    expect(drops(3).length).toBeGreaterThan(10);
    for (const [drop] of drops(3)) expect(Math.abs(drop.y)).toBeLessThanOrEqual(brush.size);
  });
});

describe('Pencil samples', () => {
  it('covers the whole tilt range measured on the Duo', () => {
    expect(tiltFrom(Math.PI / 2)).toBeCloseTo(0);
    expect(tiltFrom((16 * Math.PI) / 180)).toBeCloseTo(1);
    expect(tiltFrom(0)).toBe(1);
  });

  it('works out a steady speed, even when points share a time', () => {
    const maker = new SampleMaker();
    let speed = 0;
    for (let i = 0; i < 200; i += 1) {
      const time = 1000 + Math.floor(i / 2) * 6;
      speed = maker.next({ x: i * 3, y: 0, time, tilt: 0, azimuth: 0 }).speed;
      expect(Number.isFinite(speed)).toBe(true);
    }
    // Six units every six milliseconds.
    expect(speed).toBeGreaterThan(850);
    expect(speed).toBeLessThan(1150);
  });
});
