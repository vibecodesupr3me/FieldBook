import { describe, expect, it } from 'vitest';
import { fresh, parse, plan, record, report, startAt, tries, type Progress } from '../src/ui/finder/plan';

const start = (): Progress => ({ ...fresh(), running: true });
const good = (progress: Progress, times: number) => {
  let next = progress;
  for (let i = 0; i < times; i += 1) next = record(next, null);
  return next;
};

describe('the crash finder', () => {
  it('moves on to the next part after a crash', () => {
    const next = record(good(start(), 6), 'brush 8');
    expect(next).toMatchObject({ running: true, at: 1 });
    expect(next.results[0]).toEqual({ good: 6, crash: 'brush 8' });
    expect(report(next, 'Duo', true)).toContain('Long pause first: CRASHED on try 7 (brush 8)');
  });

  it('goes through every change and then ends', () => {
    let next = record(start(), 'x');
    for (let i = 1; i < plan.length; i += 1) next = good(next, tries);
    expect(next).toMatchObject({ running: false, at: plan.length });
    expect(report(next, '', false)).toContain('Small sheet: 20 of 20 fine');
  });

  it('remembers across a crash, and starts over from damaged notes', () => {
    const next = record(good(start(), 3), 'x');
    expect(parse(JSON.stringify(next))).toEqual(next);
    expect(parse('{')).toEqual(fresh());
    expect(parse(null)).toEqual(fresh());
  });

  it('starts at any part and keeps the other results', () => {
    const next = startAt(record(good(start(), 4), 'x'), 3);
    expect(next).toMatchObject({ running: true, at: 3 });
    expect(next.results[0]).toEqual({ good: 4, crash: 'x' });
    expect(record(next, 'y')).toMatchObject({ running: true, at: 4 });
    expect(startAt(next, 0).results[0]).toEqual({ good: 0, crash: null });
  });
});
