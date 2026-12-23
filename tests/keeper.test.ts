import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action, EngineState, Piece } from '../src/engine';
import { Keeper, openLast, type Sheet } from '../src/ui/keeper';

const sheet: Sheet = { width: 200, height: 150, paper: 'rough' };

const memory = () => {
  const kept = new Map<string, unknown>();
  const state = { full: false };
  const files = {
    write: async (changes: ReadonlyMap<string, unknown>) => {
      if (state.full) throw new Error('full');
      for (const [name, value] of changes) {
        if (value === null) kept.delete(name);
        else kept.set(name, structuredClone(value));
      }
    },
    read: async (name: string) => kept.get(name),
    names: async (start: string) => [...kept.keys()].filter((name) => name.startsWith(start)),
    protect: async () => true,
  };
  return { kept, files, state };
};

const piece = (layer: Piece['layer'], index: number, step: number): Piece => ({
  layer,
  index,
  step,
  parts: layer === 'dry' ? [new Uint16Array([step, index])] : [new Uint16Array([step, index]), null],
});
const end = (step: number): Action => ({ step, kind: 'end' });
/** The keeper stores this without looking at it. */
const stateAt = (steps: number) => ({ steps }) as EngineState;
const stepsOf = (actions: readonly Action[]) => actions.map(({ step }) => step);
const settled = () => vi.advanceTimersByTimeAsync(0);

async function newKeeper(files: ReturnType<typeof memory>['files']) {
  const keeper = new Keeper(files);
  keeper.startNew(sheet);
  await settled();
  return keeper;
}

/** Hands over a copy, or only the first few pieces of it. */
async function copy(keeper: Keeper, step: number, wet: number[], dry: number[], cutShort?: number) {
  const pieces = [
    ...wet.map((index) => piece('wet', index, step)),
    ...dry.map((index) => piece('dry', index, step + 3)),
  ];
  keeper.begin({ step, pieces, state: stateAt(step) });
  await Promise.allSettled(pieces.slice(0, cutShort).map((each) => keeper.keep(each)));
  if (cutShort === undefined) await keeper.end();
}

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

describe('keeping a painting', () => {
  it('finds nothing on a phone that never kept one', async () => {
    expect(await openLast(memory().files)).toBeNull();
  });

  it('stores an empty sheet at once, and a stroke within half a second', async () => {
    const { files } = memory();
    const keeper = await newKeeper(files);
    expect(keeper.status()).toBe('Saved');
    keeper.did(end(1));
    expect(keeper.status()).toBe('Saving');
    await vi.advanceTimersByTimeAsync(500);
    expect(keeper.status()).toBe('Saved');
    const opened = (await openLast(files))!;
    expect(opened.latest).toMatchObject({ step: 0, state: null, sheet });
    expect(stepsOf(opened.painting.actions)).toEqual([1]);
  });

  it('opens the last whole copy, with dry pieces from earlier ones, and what came after', async () => {
    const { kept, files } = memory();
    const keeper = await newKeeper(files);
    keeper.did(end(5));
    await copy(keeper, 10, [1, 2], [5]);
    keeper.did(end(20));
    keeper.flush();
    await copy(keeper, 400, [2], [6]);
    keeper.did(end(401));
    keeper.flush();
    await settled();
    const { painting, latest, bad } = (await openLast(files))!;
    expect(bad).toBe(0);
    expect(latest.state).toEqual({ steps: 400 });
    expect(painting.pieces.map(({ layer, index, step }) => [layer, index, step])).toEqual([
      ['wet', 2, 400], ['dry', 5, 13], ['dry', 6, 403],
    ]);
    expect(stepsOf(painting.actions)).toEqual([401]);
    // Older strokes are part of the copy now, so they are gone.
    expect([...kept.keys()].filter((name) => name.includes('/actions/'))).toHaveLength(1);
  });

  it('uses the copy before when a crash cuts one short, with everything done since', async () => {
    const { files } = memory();
    const keeper = await newKeeper(files);
    await copy(keeper, 10, [1, 2], [5]);
    keeper.did(end(20));
    keeper.begin({ step: 400, pieces: [], state: stateAt(400) });
    keeper.did(end(405));
    await keeper.keep(piece('wet', 1, 400));
    keeper.did(end(410));
    await keeper.keep(piece('dry', 5, 412)); // brings the strokes before it along
    const { painting, latest, bad } = (await openLast(files))!;
    expect(bad).toBe(0);
    expect(latest.step).toBe(10);
    expect(painting.pieces.map(({ step }) => step)).toEqual([10, 10, 412]);
    expect(stepsOf(painting.actions)).toEqual([20, 405, 410]);
  });

  it('goes on with an opened painting, also when that is cut short again', async () => {
    const { files } = memory();
    const first = await newKeeper(files);
    await copy(first, 10, [1], [5]);
    first.did(end(20));
    await copy(first, 400, [1], [], 0);
    first.did(end(402));
    await first.close();
    const second = new Keeper(files);
    second.resume((await openLast(files))!);
    second.did(end(410));
    second.flush();
    await settled();
    expect(stepsOf((await openLast(files))!.painting.actions)).toEqual([20, 402, 410]);
    await copy(second, 500, [2], [6]);
    second.did(end(501));
    await second.close();
    const { painting, latest } = (await openLast(files))!;
    expect(latest.step).toBe(500);
    expect(painting.pieces.map(({ index }) => index)).toEqual([2, 5, 6]);
    expect(stepsOf(painting.actions)).toEqual([501]);
  });

  it('leaves out pieces that are missing or damaged, and says how many', async () => {
    const { kept, files } = memory();
    await copy(await newKeeper(files), 10, [1, 2], [5]);
    const names = [...kept.keys()].filter((name) => name.includes('/wet-'));
    kept.delete(names[0]!);
    (kept.get(names[1]!) as Piece).parts[0]![0] = 7;
    const dry = [...kept.keys()].find((name) => name.includes('/dry/'))!;
    (kept.get(dry) as Piece).parts[0]![0] = 7;
    const opened = (await openLast(files))!;
    expect(opened.bad).toBe(3);
    expect(opened.painting.pieces).toHaveLength(0);
    // Said once. The next copy no longer counts on them.
    const next = new Keeper(files);
    next.resume(opened);
    await copy(next, 400, [1], [6]);
    expect((await openLast(files))!.bad).toBe(0);
  });

  it('does not say Saved before a new sheet is really stored', async () => {
    const { files, state } = memory();
    const old = await newKeeper(files);
    await copy(old, 10, [1], [5]);
    await old.close();
    vi.advanceTimersByTime(5000);
    state.full = true;
    const keeper = await newKeeper(files);
    keeper.did(end(1));
    await vi.advanceTimersByTimeAsync(600);
    expect(keeper.status()).toContain('Not saved');
    expect((await openLast(files))!.latest.step).toBe(10); // the old one is still there
    state.full = false;
    await vi.advanceTimersByTimeAsync(600);
    expect(keeper.status()).toBe('Saved');
    const { latest, painting } = (await openLast(files))!;
    expect(latest.step).toBe(0);
    expect(stepsOf(painting.actions)).toEqual([1]);
  });

  it('a new sheet takes the place of the old one and clears it away', async () => {
    const { kept, files } = memory();
    kept.set('copy/abc/dry/1', 'from version 21');
    const old = await newKeeper(files);
    await copy(old, 10, [1], [5]);
    await old.close();
    vi.advanceTimersByTime(5000);
    await newKeeper(files);
    await settled();
    expect([...kept.keys()]).toEqual(['painting/latest']);
    expect((await openLast(files))!.painting).toEqual({ state: null, pieces: [], actions: [] });
  });

  it('keeps trying when the phone is full, and loses nothing nor its order', async () => {
    const { files, state } = memory();
    const keeper = await newKeeper(files);
    await copy(keeper, 10, [1], [5]);
    state.full = true;
    keeper.did(end(20));
    await vi.advanceTimersByTimeAsync(500);
    keeper.did(end(21));
    await copy(keeper, 400, [1], [5]);
    keeper.did(end(401));
    await vi.advanceTimersByTimeAsync(500);
    expect(keeper.copies).toBe(1); // that copy was not whole
    expect(keeper.status()).toContain('Not saved');
    expect(keeper.report().join()).toContain('full');
    expect((await openLast(files))!.latest.step).toBe(10);
    state.full = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(keeper.status()).toBe('Saved');
    const { painting, bad } = (await openLast(files))!;
    expect(bad).toBe(0);
    expect(stepsOf(painting.actions)).toEqual([20, 21, 401]);
    await copy(keeper, 700, [1], [5]);
    expect((await openLast(files))!.latest.step).toBe(700);
  });

  it('has stored everything once it is closed', async () => {
    const { files } = memory();
    const keeper = await newKeeper(files);
    keeper.did(end(3));
    await keeper.close();
    expect(stepsOf((await openLast(files))!.painting.actions)).toEqual([3]);
  });
});
