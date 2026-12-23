import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action, EngineState, Piece, Replay } from '../src/engine';
import { engineVersion } from '../src/engine/recording';
import { Keeper, openLast, openRecording, type Sheet } from '../src/ui/keeper';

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

type Listed = Omit<Piece, 'parts'>;
const piece = ({ layer, index, version }: Listed): Piece => ({
  layer,
  index,
  version,
  parts: layer === 'dry' ? [new Uint16Array([version, index])] : [new Uint16Array([7, index]), null],
});
const end = (step: number): Action => ({ step, kind: 'end' });
const first = { x: 1, y: 2, tilt: 0, azimuth: 0, speed: 3, time: 0 };
const brush = { tool: 'water' as const, size: 9, mix: [], water: 1, load: 0 };
const begin = (step: number, moment: number): Action => ({ step, kind: 'begin', moment, brush, first });
const jump = (step: number, to: number, moment: number): Action => ({ step, kind: 'jump', to, moment });
/** The keeper stores this without looking at it. */
const stateAt = (steps: number) => ({ steps }) as EngineState;
const stepsOf = (actions: readonly Replay[]) => actions.map(({ step }) => step);
const stateOf = async (files: ReturnType<typeof memory>['files']) =>
  (await openLast(files))!.painting.state?.steps ?? 0;
const settled = () => vi.advanceTimersByTimeAsync(0);

async function newKeeper(files: ReturnType<typeof memory>['files']) {
  const keeper = new Keeper(files);
  keeper.startNew(sheet);
  await settled();
  return keeper;
}

const listed = (wet: number[], dry: [index: number, version: number][]): Listed[] => [
  ...wet.map((index): Listed => ({ layer: 'wet', index, version: 0 })),
  ...dry.map(([index, version]): Listed => ({ layer: 'dry', index, version })),
];

/** Hands over a copy as the engine does, or only the first few pieces of it. Gives what it handed over. */
async function copy(
  keeper: Keeper, step: number, wet: number[], dry: [index: number, version: number][], cutShort?: number,
) {
  const pieces = listed(wet, dry);
  keeper.begin({ pieces, state: stateAt(step) });
  const missing = pieces.filter(({ layer, index, version }) => layer === 'wet' || !keeper.has(index, version));
  await Promise.allSettled(missing.slice(0, cutShort).map((each) => keeper.keep(piece(each))));
  if (cutShort === undefined) await keeper.end();
  return missing.map(({ layer, index, version }) => [layer, index, version]);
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
    expect(opened.latest).toMatchObject({ sheet });
    expect(opened.painting.state).toBeNull();
    expect(stepsOf(opened.painting.actions)).toEqual([1]);
  });

  it('opens the last whole copy, with dry pieces from earlier ones, and what came after', async () => {
    const { files } = memory();
    const keeper = await newKeeper(files);
    keeper.did(end(5));
    await copy(keeper, 10, [1, 2], [[5, 1], [7, 2]]);
    keeper.did(end(20));
    keeper.flush();
    // Only what is new is handed over again.
    expect(await copy(keeper, 400, [2], [[5, 1], [6, 3], [7, 4]])).toEqual([
      ['wet', 2, 0], ['dry', 6, 3], ['dry', 7, 4],
    ]);
    keeper.did(end(401));
    keeper.flush();
    await settled();
    const { painting, bad } = (await openLast(files))!;
    expect(bad).toBe(0);
    expect(painting.state).toEqual({ steps: 400 });
    expect(painting.pieces).toEqual(listed([2], [[5, 1], [6, 3], [7, 4]]).map(piece));
    expect(stepsOf(painting.actions)).toEqual([401]);
  });

  it('keeps only what the last copy needs, and the one before the last stroke', async () => {
    const { kept, files } = memory();
    const keeper = await newKeeper(files);
    const count = (part: string) => [...kept.keys()].filter((name) => name.includes(part)).length;
    await copy(keeper, 10, [1, 2], [[5, 1]]);
    expect(count('/pieces/')).toBe(3);
    keeper.did(begin(20, 1));
    await copy(keeper, 400, [1, 2], [[5, 1]]);
    expect(count('/pieces/')).toBe(5);
    expect(count('/actions/')).toBe(1);
    await copy(keeper, 700, [1, 2], [[5, 1]]); // nothing painted: still the copy of step 10
    expect((await openLast(files))!.latest.copies.map(({ state }) => state!.steps)).toEqual([10, 700]);
    expect(count('/pieces/')).toBe(5);
    keeper.did(begin(710, 2));
    await copy(keeper, 1000, [1], [[5, 9]]);
    expect((await openLast(files))!.latest.copies.map(({ state }) => state!.steps)).toEqual([700, 1000]);
    expect(count('/pieces/')).toBe(5);
    expect(count('/actions/')).toBe(1);
  });

  it('uses the copy before when a crash cuts one short, with everything done since', async () => {
    const { files } = memory();
    const keeper = await newKeeper(files);
    await copy(keeper, 10, [1, 2], [[5, 1]]);
    keeper.did(end(20));
    keeper.begin({ pieces: listed([1], [[5, 2]]), state: stateAt(400) });
    keeper.did(end(405));
    await keeper.keep(piece({ layer: 'wet', index: 1, version: 0 }));
    keeper.did(end(410));
    await keeper.keep(piece({ layer: 'dry', index: 5, version: 2 }));
    const { painting, bad } = (await openLast(files))!;
    expect(bad).toBe(0);
    expect(painting.state).toEqual({ steps: 10 });
    expect(painting.pieces).toEqual(listed([1, 2], [[5, 1]]).map(piece));
    expect(stepsOf(painting.actions)).toEqual([20, 405, 410]);
  });

  it('starts a copy over when the painting went back, and clears what the first try left', async () => {
    const { kept, files } = memory();
    const keeper = await newKeeper(files);
    await copy(keeper, 10, [1], []);
    await copy(keeper, 400, [1, 2], [[5, 1], [6, 2]], 3);
    expect(await copy(keeper, 410, [1], [[5, 1]])).toEqual([['wet', 1, 0]]); // piece 5 was kept
    expect(keeper.copies).toBe(2);
    expect((await openLast(files))!.painting.pieces).toEqual(listed([1], [[5, 1]]).map(piece));
    expect([...kept.keys()].filter((name) => name.includes('/pieces/'))).toHaveLength(2);
  });

  it('does not bring back a stroke that was undone just before a crash', async () => {
    const { files } = memory();
    const keeper = await newKeeper(files);
    await copy(keeper, 10, [1], []);
    keeper.did(begin(20, 1));
    await copy(keeper, 400, [1, 2], []);
    expect(await stateOf(files)).toBe(400);
    keeper.did(jump(450, 1, 2));
    keeper.flush();
    await settled();
    const { painting } = (await openLast(files))!;
    expect(painting.state).toEqual({ steps: 10 });
    expect(painting.actions).toEqual([{ kind: 'skip', step: 20, to: 450 }]);
    // Redo leads back to the page of the newest copy.
    keeper.did(jump(460, 2, 3));
    keeper.flush();
    await settled();
    expect((await openLast(files))!.painting).toMatchObject({
      state: { steps: 400 }, actions: [{ kind: 'skip', step: 450, to: 460 }],
    });
    await copy(keeper, 500, [1, 2], []);
    expect(await stateOf(files)).toBe(500);
    // From before every copy that is left: as near as it gets, without failing.
    keeper.did(jump(600, 99, 4));
    keeper.flush();
    await settled();
    expect((await openLast(files))!.painting.actions).toEqual([{ kind: 'skip', step: 0, to: 600 }]);
  });

  it('goes on with an opened painting, also when that is cut short again', async () => {
    const { files } = memory();
    const first = await newKeeper(files);
    await copy(first, 10, [1], [[5, 1]]);
    first.did(end(20));
    await copy(first, 400, [1], [[5, 2]], 0);
    first.did(end(402));
    await first.close();
    const second = new Keeper(files);
    second.resume((await openLast(files))!, sheet);
    expect([second.has(5, 1), second.has(5, 2)]).toEqual([true, false]);
    second.did(end(410));
    second.flush();
    await settled();
    expect(stepsOf((await openLast(files))!.painting.actions)).toEqual([20, 402, 410]);
    await copy(second, 500, [2], [[5, 1], [6, 2]]);
    second.did(end(501));
    await second.close();
    const { painting } = (await openLast(files))!;
    expect(painting.state).toEqual({ steps: 500 });
    expect(painting.pieces).toEqual(listed([2], [[5, 1], [6, 2]]).map(piece));
    expect(stepsOf(painting.actions)).toEqual([501]);
  });

  it('opens a painting from version 22, and goes on with it', async () => {
    const { kept, files } = memory();
    const store = async (name: string, step: number) => {
      const [, layer, index] = name.split('/') as [string, string, string];
      const { parts } = piece({ layer: layer === 'dry' ? 'dry' : 'wet', index: Number(index), version: 1 });
      const empty = memory();
      const keeper = await newKeeper(empty.files);
      keeper.begin({ pieces: [], state: stateAt(0) });
      await keeper.keep({ layer: 'dry', index: 0, version: 1, parts });
      const { sum } = [...empty.kept].find(([key]) => key.includes('/pieces/'))![1] as { sum: number };
      kept.set(`painting/${name}`, { step, parts, sum });
    };
    for (const name of ['old/wet-1/3', 'old/dry/5', 'old/dry/12']) await store(name, 10);
    await store('old/wet-0/3', 4);
    kept.set('painting/latest', {
      id: 'old', sheet, copy: 4, turn: 1, step: 10, state: stateAt(10), time: 0, wet: [3], dry: [5, 12],
    });
    kept.set('painting/old/actions/00000003/00000020', [end(5)]);
    kept.set('painting/old/actions/00000004/00000021', [end(12)]);
    const opened = (await openLast(files))!;
    expect(opened.bad).toBe(0);
    expect(opened.painting.state).toEqual({ steps: 10 });
    expect(opened.painting.pieces.map(({ layer, index, version }) => [layer, index, version])).toEqual([
      ['wet', 3, 0], ['dry', 5, 1], ['dry', 12, 1],
    ]);
    expect(stepsOf(opened.painting.actions)).toEqual([12]);
    const keeper = new Keeper(files);
    keeper.resume(opened, sheet);
    keeper.did(begin(20, 1));
    await copy(keeper, 300, [], [[5, 1], [12, 2]]);
    keeper.did(begin(310, 2));
    await copy(keeper, 700, [], [[5, 3], [12, 2]]);
    expect((await openLast(files))!.painting.pieces).toEqual(listed([], [[5, 3], [12, 2]]).map(piece));
    // Nothing is left but what the two copies need.
    expect([...kept.keys()].filter((name) => /wet|actions\/0000000[34]/.test(name))).toEqual([]);
  });

  it('goes on with a painting on a larger sheet, and stores all of it anew', async () => {
    const { files } = memory();
    const first = await newKeeper(files);
    await copy(first, 10, [1], [[5, 1], [7, 2]]);
    first.did(begin(20, 1));
    await first.close();
    // As versions 22 and 23 wrote it: the size only once, with the sheet.
    const latest = (await files.read('painting/latest')) as { copies: { size?: unknown }[] };
    for (const each of latest.copies) delete each.size;
    await files.write(new Map([['painting/latest', latest]]));

    const larger: Sheet = { ...sheet, height: sheet.height + 256 };
    const { width, height } = sheet;
    const resume = async () => {
      const opened = (await openLast(files))!;
      expect(opened.painting.size).toEqual({ width, height });
      const keeper = new Keeper(files);
      keeper.resume(opened, larger);
      return { keeper, opened };
    };
    // Closed before anything new was copied: still the small painting, with what came after.
    const second = await resume();
    second.keeper.did(end(30));
    await second.keeper.close();
    const { keeper, opened } = await resume();
    expect(stepsOf(opened.painting.actions)).toEqual([20, 30]);
    expect(keeper.has(5, 1)).toBe(false);
    expect(await copy(keeper, 400, [1], [[5, 1], [7, 2]])).toHaveLength(3);
    const grown = (await openLast(files))!;
    expect(grown.painting.size).toEqual({ width, height: larger.height });
    expect(grown.latest.sheet).toEqual(larger);
    expect(grown.painting.pieces).toHaveLength(3);
    // The older copy, from before the stroke, still knows how large it was.
    expect(grown.latest.copies.map(({ size }) => size?.height)).toEqual([height, larger.height]);
  });

  it('leaves out pieces that are missing or damaged, and says how many', async () => {
    const { kept, files } = memory();
    await copy(await newKeeper(files), 10, [1, 2], [[5, 1]]);
    const names = [...kept.keys()].filter((name) => name.includes('/pieces/'));
    kept.delete(names[0]!);
    for (const name of names.slice(1)) (kept.get(name) as Piece).parts[0]![0] = 9;
    const opened = (await openLast(files))!;
    expect(opened.bad).toBe(3);
    expect(opened.painting.pieces).toHaveLength(0);
    // Said once. The next copy no longer counts on them.
    const next = new Keeper(files);
    next.resume(opened, sheet);
    expect(next.has(5, 1)).toBe(false);
    await copy(next, 400, [1], [[6, 2]]);
    expect((await openLast(files))!.bad).toBe(0);
  });

  it('does not say Saved before a new sheet is really stored', async () => {
    const { files, state } = memory();
    const old = await newKeeper(files);
    await copy(old, 10, [1], [[5, 1]]);
    await old.close();
    vi.advanceTimersByTime(5000);
    state.full = true;
    const keeper = await newKeeper(files);
    keeper.did(end(1));
    await vi.advanceTimersByTimeAsync(600);
    expect(keeper.status()).toContain('Not saved');
    expect(await stateOf(files)).toBe(10); // the old one is still there
    state.full = false;
    await vi.advanceTimersByTimeAsync(600);
    expect(keeper.status()).toBe('Saved');
    const { painting } = (await openLast(files))!;
    expect(painting.state).toBeNull();
    expect(stepsOf(painting.actions)).toEqual([1]);
  });

  it('a new sheet takes the place of the old one and clears it away', async () => {
    const { kept, files } = memory();
    kept.set('copy/abc/dry/1', 'from version 21');
    const old = await newKeeper(files);
    await copy(old, 10, [1], [[5, 1]]);
    await old.close();
    vi.advanceTimersByTime(5000);
    await newKeeper(files);
    await settled();
    expect([...kept.keys()]).toEqual(['painting/latest']);
    const { width, height } = sheet;
    const empty = { size: { width, height }, state: null, pieces: [], actions: [] };
    expect((await openLast(files))!.painting).toEqual(empty);
  });

  it('keeps trying when the phone is full, and loses nothing nor its order', async () => {
    const { files, state } = memory();
    const keeper = await newKeeper(files);
    await copy(keeper, 10, [1], [[5, 1]]);
    state.full = true;
    keeper.did(end(20));
    await vi.advanceTimersByTimeAsync(500);
    keeper.did(end(21));
    await copy(keeper, 400, [1], [[5, 1]]);
    keeper.did(end(401));
    await vi.advanceTimersByTimeAsync(500);
    expect(keeper.copies).toBe(1); // that copy was not whole
    expect(keeper.status()).toContain('Not saved');
    expect(keeper.report().join()).toContain('full');
    expect(await stateOf(files)).toBe(10);
    state.full = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(keeper.status()).toBe('Saved');
    const { painting, bad } = (await openLast(files))!;
    expect(bad).toBe(0);
    expect(stepsOf(painting.actions)).toEqual([20, 21, 401]);
    await copy(keeper, 700, [1], [[5, 1]]);
    expect(await stateOf(files)).toBe(700);
  });

  it('keeps every stroke for the replay, also after closing, and pictures of the pauses', async () => {
    const { kept, files } = memory();
    const done: Action[] = [];
    const act = (keeper: Keeper, ...actions: Action[]) => {
      for (const action of actions) keeper.did(action);
      done.push(...actions);
    };
    let keeper = await newKeeper(files);
    expect((await openRecording(files))!.actions).toEqual([]);
    act(keeper, begin(1, 1), { step: 2, kind: 'add', samples: [first, first] }, end(3));
    await copy(keeper, 10, [1], [[5, 1]]);
    act(keeper, begin(20, 2), end(25));
    await copy(keeper, 400, [1], [[5, 1]]);
    await keeper.keepStage({ file: new Blob(['a picture'], { type: 'image/jpeg' }), width: 9, height: 8, step: 400 });
    act(keeper, begin(500, 3), end(505), jump(520, 3, 4));
    await copy(keeper, 900, [1], [[5, 1]]);
    await keeper.close();
    const report = keeper.report().join();
    expect(report).toContain('recording of 3 strokes with 5 points, 1 small pictures');

    const opened = (await openLast(files))!;
    keeper = new Keeper(files);
    keeper.resume(opened, sheet);
    await settled();
    expect(keeper.report().join()).toContain('recording of 3 strokes with 5 points, 1 small pictures');
    act(keeper, begin(910, 5), end(915));
    await copy(keeper, 1300, [1], [[5, 2]]);
    act(keeper, begin(1310, 6));
    await copy(keeper, 1700, [1], [[5, 3]]);
    act(keeper, end(1800));
    await keeper.close();
    expect(await openRecording(files)).toEqual({ sheet, engines: [engineVersion], actions: done });
    const names = [...kept.keys()];
    expect(names.filter((name) => name.includes('/replay/strokes/')).length).toBeGreaterThan(1);
    const [stage] = names.filter((name) => name.includes('/replay/pictures/')).map((name) => kept.get(name));
    expect(stage).toMatchObject({ step: 400, width: 9, height: 8, type: 'image/jpeg', at: 1_000_000 });
    expect(new TextDecoder().decode((stage as { bytes: ArrayBuffer }).bytes)).toBe('a picture');

    // It goes together with the painting.
    await vi.advanceTimersByTimeAsync(1);
    keeper = await newKeeper(files);
    expect([...kept.keys()].filter((name) => name.includes('/replay/'))).toEqual([]);
  });

  it('records nothing for a painting whose first strokes are gone already', async () => {
    const { kept, files } = memory();
    let keeper = await newKeeper(files);
    const latest = kept.get('painting/latest') as { recording?: unknown };
    delete latest.recording; // as before version 25
    keeper = new Keeper(files);
    keeper.resume((await openLast(files))!, sheet);
    expect(keeper.recorded).toBe(false);
    for (const step of [10, 400, 800]) {
      keeper.did(begin(step - 5, step));
      await copy(keeper, step, [1], [[5, 1]]);
    }
    await keeper.keepStage({ file: new Blob(['a']), width: 1, height: 1, step: 1 });
    await keeper.close();
    expect([...kept.keys()].filter((name) => name.includes('/replay/'))).toEqual([]);
    expect(await openRecording(files)).toBeNull();
    expect(keeper.report().join()).toContain('no recording');
  });

  it('has stored everything once it is closed', async () => {
    const { files } = memory();
    const keeper = await newKeeper(files);
    keeper.did(end(3));
    await keeper.close();
    expect(stepsOf((await openLast(files))!.painting.actions)).toEqual([3]);
  });
});
