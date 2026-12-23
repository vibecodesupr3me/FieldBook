import { describe, expect, it } from 'vitest';
import { drawingRatio } from '../src/ui/lab/drawingSize';
import { LabLog } from '../src/ui/lab/labLog';

const memory = () => {
  const kept = new Map<string, string>();
  return {
    read: (key: string) => kept.get(key) ?? null,
    write: (key: string, value: string) => Boolean(kept.set(key, value)),
  };
};
const now = () => new Date(2026, 0, 1, 8, 20, 5);

describe('the lab log', () => {
  it('survives the page being thrown away', () => {
    const storage = memory();
    const log = new LabLog(storage, now);
    log.add('started');
    log.still('painting, 2 s');
    log.still('painting, 4 s');
    expect(new LabLog(storage, now).all()).toEqual([
      '08:20:05 started',
      '08:20:05 still painting, 4 s',
    ]);
  });

  it('stays short and ignores damaged notes', () => {
    const storage = memory();
    storage.write('field-book.lab-log', '{broken');
    const log = new LabLog(storage, now);
    for (let i = 0; i < 50; i += 1) log.add(`${i}`);
    expect(log.all()).toHaveLength(14);
    expect(log.all().at(-1)).toContain('49');
  });
});

describe('the drawing size', () => {
  it('never draws more than the Duo has proven, and less after a crash', () => {
    const open = { width: 951, height: 669 };
    const pixels = (ratio: number) => open.width * open.height * ratio ** 2;
    expect(drawingRatio({ width: 466, height: 669 }, 3, 0)).toBe(3);
    expect(pixels(drawingRatio(open, 3, 0))).toBeLessThanOrEqual(2_824_000);
    expect(drawingRatio(open, 3, 0)).toBeGreaterThan(2);
    expect(pixels(drawingRatio(open, 3, 1))).toBeCloseTo(pixels(drawingRatio(open, 3, 0)) / 2, 0);
    expect(drawingRatio(open, 1, 0)).toBe(1);
  });
});
