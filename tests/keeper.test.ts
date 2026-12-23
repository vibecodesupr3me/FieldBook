import { describe, expect, it } from 'vitest';
import type { Piece } from '../src/engine';
import { Keeper, lookAtLast } from '../src/ui/keeper';

const memory = () => {
  const kept = new Map<string, unknown>();
  const files = {
    write: async (changes: ReadonlyMap<string, unknown>) => {
      for (const [name, value] of changes) {
        if (value === null) kept.delete(name);
        else kept.set(name, structuredClone(value));
      }
    },
    read: async (name: string) => kept.get(name),
    names: async (start: string) => [...kept.keys()].filter((name) => name.startsWith(start)),
    protect: async () => true,
  };
  return { kept, files };
};

const piece = (layer: Piece['layer'], index: number, step: number): Piece => ({
  layer,
  index,
  step,
  parts: layer === 'dry' ? [new Uint16Array([step, index])] : [new Uint16Array([step, index]), null],
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Hands over a copy, or only the first few pieces of it. */
async function copy(keeper: Keeper, step: number, wet: number[], dry: number[], cutShort?: number) {
  const pieces = [
    ...wet.map((index) => piece('wet', index, step)),
    ...dry.map((index) => piece('dry', index, step + 3)),
  ];
  keeper.begin(step, pieces);
  await Promise.all(pieces.slice(0, cutShort).map((each) => keeper.keep(each)));
  if (cutShort === undefined) keeper.end();
  await settled();
}

const clock = (start: number) => () => start++;

describe('keeping copies', () => {
  it('finds nothing on a phone that never kept one', async () => {
    expect(await lookAtLast(memory().files)).toBeNull();
  });

  it('finds the last copy whole, with dry pieces from earlier copies', async () => {
    const { files } = memory();
    const keeper = new Keeper(files, undefined, clock(1000));
    await copy(keeper, 10, [1, 2], [5]);
    await copy(keeper, 400, [2], [6]);
    expect(keeper.copies).toBe(2);
    expect(await lookAtLast(files)).toMatchObject({ pieces: 3, bad: 0 }); // wet 2, dry 5 and 6
  });

  it('still has the copy before when a crash cuts one short', async () => {
    const { files } = memory();
    const keeper = new Keeper(files, undefined, clock(1000));
    await copy(keeper, 10, [1, 2], [5]);
    await copy(keeper, 400, [1, 2], [5], 1);
    expect(keeper.progress()).toBe('copy 2, 1 of 3 pieces');
    expect(await lookAtLast(files)).toMatchObject({ pieces: 3, bad: 0 });
  });

  it('notices pieces that are missing or damaged', async () => {
    const { kept, files } = memory();
    await copy(new Keeper(files, undefined, clock(1000)), 10, [1, 2], [5]);
    const names = [...kept.keys()].filter((name) => name.includes('/wet-'));
    kept.delete(names[0]!);
    (kept.get(names[1]!) as Piece).parts[0]![0] = 7;
    expect(await lookAtLast(files)).toMatchObject({ pieces: 3, bad: 2 });
  });

  it('replaces the copy of an older sheet only once the new one is whole', async () => {
    const { kept, files } = memory();
    await copy(new Keeper(files, undefined, clock(1000)), 10, [1], [5]);
    const next = new Keeper(files, undefined, clock(9_000_000));
    await copy(next, 10, [3], [4], 1);
    expect(await lookAtLast(files)).toMatchObject({ pieces: 2, bad: 0 });
    const last = new Keeper(files, undefined, clock(99_000_000));
    await copy(last, 10, [3], []);
    expect(await lookAtLast(files)).toMatchObject({ pieces: 1, bad: 0 });
    expect(kept.size).toBe(2); // that piece, and the note about it
  });

  it('writes nothing until the last copy has been looked at', async () => {
    const { kept, files } = memory();
    let done = () => {};
    const keeper = new Keeper(files, new Promise<void>((resolve) => (done = resolve)), clock(1000));
    keeper.begin(10, [{ layer: 'wet', index: 1 }]);
    void keeper.keep(piece('wet', 1, 10));
    await settled();
    expect(kept.size).toBe(0);
    done();
    await settled();
    expect(kept.size).toBe(1);
  });

  it('never calls a copy whole when the phone is full, and says why', async () => {
    const { files } = memory();
    const full = { ...files, write: async () => Promise.reject(new Error('full')) };
    const keeper = new Keeper(full, undefined, clock(1000));
    await copy(keeper, 10, [1], []);
    expect(keeper.copies).toBe(0);
    expect(keeper.report().join()).toContain('storing failed: Error: full');
  });
});
