import { describe, expect, it } from 'vitest';
import type { Action, Replay } from '../src/engine';
import { pathOf, Timeline } from '../src/engine/timeline';

const begin = (step: number, moment: number) => ({ kind: 'begin', step, moment }) as Action;
const end = (step: number): Action => ({ kind: 'end', step });
const jump = (step: number, to: number, moment: number): Action => ({ kind: 'jump', step, to, moment });
const drying = (step: number, multiplier: number): Action => ({ kind: 'drying', step, multiplier });
const short = (path: readonly Replay[]) =>
  path.map((one) =>
    one.kind === 'skip'
      ? `skip ${one.step}-${one.to}`
      : `${one.kind}${one.kind === 'begin' ? ` ${one.moment}` : ''} @${one.step}`,
  );

describe('the way to where a list ends', () => {
  it('is the list itself when nothing was undone', () => {
    const log = [begin(1, 1), end(5), drying(7, 2)];
    expect(pathOf(log)).toEqual({ path: log, whole: true });
  });

  it('leaves out a stroke that was undone, but keeps the settings', () => {
    const log = [begin(1, 1), end(5), begin(10, 2), drying(12, 3), end(15), jump(40, 2, 3), begin(50, 4)];
    const { path, whole } = pathOf(log);
    expect(whole).toBe(true);
    expect(short(path)).toEqual(['begin 1 @1', 'end @5', 'skip 10-40', 'drying @40', 'begin 4 @50']);
  });

  it('follows undo, undo, redo, redo and a new stroke', () => {
    const strokes = [begin(1, 1), end(5), begin(10, 2), end(15)];
    const undone = [...strokes, jump(20, 2, 3), jump(30, 1, 4)];
    expect(short(pathOf(undone).path)).toEqual(['skip 1-30']);
    const redone = [...undone, jump(35, 2, 5), jump(40, 3, 6)];
    expect(short(pathOf(redone.slice(0, -1)).path)).toEqual(['begin 1 @1', 'end @5', 'skip 10-35']);
    // Back at the end: both strokes, and the page as it was at step 20.
    expect(short(pathOf([...redone, begin(50, 7)]).path)).toEqual([
      'begin 1 @1', 'end @5', 'begin 2 @10', 'end @15', 'skip 20-40', 'begin 7 @50',
    ]);
  });

  it('says so when it leads to before the list', () => {
    const { path, whole } = pathOf([end(105), drying(110, 2), jump(120, 8, 11), begin(130, 12)]);
    expect(whole).toBe(false);
    expect(short(path)).toEqual(['skip 0-120', 'drying @120', 'begin 12 @130']);
  });
});

/** Plays an engine whose page is only the list of strokes on it. */
function play(room = Infinity) {
  let page = '';
  let step = 0;
  let id = 0;
  const kept = new Set<{ page: string }>();
  const again: number[] = []; // strokes painted again, for each time it went back or forward
  const timeline = new Timeline<{ page: string }>((snapshot) => {
    if (!kept.delete(snapshot)) throw new Error('given up twice');
  });
  const take = (all: boolean) => {
    while (kept.size >= room) if (!timeline.giveUp(all)) return null;
    const snapshot = { page };
    kept.add(snapshot);
    return snapshot;
  };
  const go = (target: ReturnType<typeof timeline.forward>) => {
    if (!target) return false;
    const { snapshot, way } = timeline.wayTo(target);
    expect(kept.has(snapshot)).toBe(true);
    page = snapshot.page;
    for (const passed of way) {
      for (const one of passed.since) if (one.kind === 'begin') page += String.fromCharCode(one.moment!);
      passed.snapshot ??= take(false);
    }
    again.push(way.length);
    timeline.arrive(target, step);
    return true;
  };
  return {
    kept,
    again,
    timeline,
    page: () => page,
    stroke(name: string, steps = 10) {
      timeline.cut();
      timeline.mark((id = name.charCodeAt(0)), step, take(true));
      timeline.record(begin(step, id));
      page += name;
      for (let i = 0; i < steps; i += 1) timeline.stepped();
      step += steps;
    },
    undo: () => go(timeline.back((id += 1), step, () => take(false))),
    redo: () => go(timeline.forward()),
  };
}

const names = Array.from({ length: 26 }, (_, i) => String.fromCharCode(97 + i));

describe('undo and redo', () => {
  it('have nothing to do on a new page', () => {
    const { undo, redo, timeline } = play();
    expect([undo(), redo()]).toEqual([false, false]);
    expect(timeline.count()).toEqual({ back: 0, forward: 0, ready: 0 });
  });

  it('go through every stroke and back to where it began', () => {
    const { stroke, undo, redo, page, timeline } = play();
    for (const name of 'abc') stroke(name);
    const seen = [];
    while (undo()) seen.push(page());
    expect(seen).toEqual(['ab', 'a', '']);
    expect(timeline.count()).toMatchObject({ back: 0, forward: 3 });
    const again = [];
    while (redo()) again.push(page());
    expect(again).toEqual(['a', 'ab', 'abc']);
    expect(timeline.count()).toMatchObject({ back: 3, forward: 0 });
    // Up and down once more, from the end.
    expect([undo(), page(), redo(), page()]).toEqual([true, 'ab', true, 'abc']);
  });

  it('drop what was undone when something new is painted', () => {
    const { stroke, undo, redo, page, timeline } = play();
    for (const name of 'abc') stroke(name);
    undo();
    undo();
    stroke('x');
    expect(page()).toBe('ax');
    expect(redo()).toBe(false);
    expect(timeline.count()).toMatchObject({ back: 2, forward: 0 });
    expect([undo(), page(), undo(), page(), undo()]).toEqual([true, 'a', true, '', false]);
  });

  it('reach at least twenty strokes back, and forget what is far behind', () => {
    const { stroke, undo, page, kept } = play();
    for (let i = 0; i < 3; i += 1) for (const name of names) stroke(name);
    expect(kept.size).toBeLessThanOrEqual(30);
    let count = 0;
    while (undo()) count += 1;
    expect(count).toBeGreaterThanOrEqual(20);
    expect(page()).toHaveLength(78 - count);
  });

  it.each([2, 3, 5, 8])('still reach that far with room for only %s moments', (room) => {
    const { stroke, undo, redo, page, kept } = play(room);
    names.forEach((name, i) => stroke(name, 1 + ((i * 7) % 11) * 10));
    const whole = names.join('');
    for (let i = 25; i >= 5; i -= 1) {
      expect(undo()).toBe(true);
      expect(page()).toBe(whole.slice(0, i));
      expect(kept.size).toBeLessThanOrEqual(room);
    }
    for (let i = 6; i <= 26; i += 1) {
      expect(redo()).toBe(true);
      expect(page()).toBe(whole.slice(0, i));
    }
  });

  it('paint little again when there is room for ten moments', () => {
    const { stroke, undo, again } = play(10);
    for (const name of names) stroke(name, 300);
    while (undo());
    expect(again).toHaveLength(26);
    expect(again.slice(0, 2)).toEqual([0, 0]);
    expect(Math.max(...again)).toBeLessThanOrEqual(3);
    // Most of the time nothing has to be painted again.
    expect(again.filter((strokes) => strokes === 0).length).toBeGreaterThanOrEqual(17);
  });

  it('give up the oldest moments only when there is no other way', () => {
    const { stroke, timeline, kept, undo } = play();
    for (const name of 'abcde') stroke(name);
    while (timeline.giveUp(false));
    expect(kept.size).toBe(1);
    expect(timeline.count().back).toBe(5);
    while (timeline.giveUp(true));
    expect(kept.size).toBe(0);
    expect(timeline.count()).toEqual({ back: 0, forward: 0, ready: 0 });
    expect(undo()).toBe(false);
    stroke('f');
    expect(timeline.count().back).toBe(1);
  });
});
