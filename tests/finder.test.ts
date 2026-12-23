import { describe, expect, it } from 'vitest';
import { fresh, parse, plan, record, report, startAt, type Progress } from '../src/ui/finder/plan';

const start = (): Progress => ({ ...fresh(), running: true });
const good = (progress: Progress, times: number) => {
  let next = progress;
  for (let i = 0; i < times; i += 1) next = record(next, null);
  return next;
};

describe('the crash finder', () => {
  it('compares with the old way when the new way holds, and then ends', () => {
    let next = good(start(), plan[0]!.tries);
    expect(next).toMatchObject({ running: true, at: 1 });
    next = record(good(next, 1), 'brush 1');
    expect(next).toMatchObject({ running: false, at: plan.length });
    const text = report(next, 'Duo', true);
    expect(text).toContain('New measuring: 40 of 40 fine');
    expect(text).toContain('Old measuring: CRASHED on try 2 (brush 1)');
    expect(text).toContain('Small sheet: not needed');
  });

  it('looks further only as long as it crashes', () => {
    const without = record(good(start(), 6), 'x');
    expect(without).toMatchObject({ running: true, at: 2 });
    expect(good(without, 20)).toMatchObject({ running: false, at: plan.length });
    let next = record(without, 'y');
    expect(next).toMatchObject({ running: true, at: 3 });
    next = good(good(next, 20), 20);
    expect(next).toMatchObject({ running: true, at: 5 });
    expect(record(next, 'z')).toMatchObject({ running: false, at: plan.length });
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
    expect(startAt(next, 0).results[0]).toEqual({ good: 0, crash: null });
  });
});
