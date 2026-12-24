import { describe, expect, it } from 'vitest';
import { drawingRatio } from '../src/ui/drawingSize';
import { Diary } from '../src/ui/diary';

const memory = () => {
  const kept = new Map<string, string>();
  return {
    read: (key: string) => kept.get(key) ?? null,
    write: (key: string, value: string) => Boolean(kept.set(key, value)),
  };
};
const now = () => new Date(2026, 0, 1, 8, 20, 5);

describe('the diary', () => {
  it('survives the page being thrown away', () => {
    const storage = memory();
    const log = new Diary(storage, now);
    log.add('started');
    log.still('painting, 2 s');
    log.still('painting, 4 s');
    expect(new Diary(storage, now).all()).toEqual([
      '08:20:05 started',
      '08:20:05 still painting, 4 s',
    ]);
  });

  it('stays short and ignores damaged notes', () => {
    const storage = memory();
    storage.write('field-book.lab-log', '{broken');
    const log = new Diary(storage, now);
    for (let i = 0; i < 90; i += 1) log.add(`${i}`);
    expect(log.all()).toHaveLength(80);
    expect(log.all().at(-1)).toContain('89');
  });
});

describe('the drawing size', () => {
  it('never draws more than the Duo has proven', () => {
    const open = { width: 951, height: 669 };
    const pixels = (ratio: number) => open.width * open.height * ratio ** 2;
    expect(drawingRatio({ width: 466, height: 669 }, 3)).toBe(3);
    expect(pixels(drawingRatio(open, 3))).toBeLessThanOrEqual(2_824_000);
    expect(drawingRatio(open, 3)).toBeGreaterThan(2);
    expect(drawingRatio(open, 1)).toBe(1);
  });
});
