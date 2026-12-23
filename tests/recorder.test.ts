import { describe, expect, it } from 'vitest';
import { Recorder } from '../src/engine/recorder';

const setUp = () => {
  const finished = new Set<number>();
  const forgotten: number[] = [];
  const recorder = new Recorder<number>(
    (id) => finished.has(id),
    (id) => forgotten.push(id),
  );
  return { finished, forgotten, recorder };
};

describe('the flight recorder', () => {
  it('names the slowest and the unfinished work', () => {
    const { finished, forgotten, recorder } = setUp();
    recorder.note('water');
    recorder.close(1, 0);
    recorder.note('brush 3');
    recorder.note('view');
    recorder.close(2, 16);
    expect(recorder.behind(20)).toBe(2);
    finished.add(1);
    expect(recorder.behind(33)).toBe(1);
    expect(forgotten).toEqual([1]);
    expect(recorder.report(50)).toEqual([
      'slowest 33 ms: water',
      'last finished 33 ms: water',
      'unfinished for 34 ms: brush 3, view',
    ]);
  });

  it('gives up on a frame after a second and starts clean after a pause', () => {
    const { recorder, forgotten } = setUp();
    recorder.close(1, 0);
    recorder.close(2, 900);
    expect(recorder.behind(1000)).toBe(1);
    recorder.settled();
    expect(recorder.behind(1001)).toBe(0);
    expect(forgotten).toEqual([1, 2]);
  });
});
