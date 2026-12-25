// Stops a painting halfway, again and again, and checks that it goes on as if nothing happened.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, Deed, WatercolorEngine } from '../src/engine';
import { startBrowser } from './browser';

declare global {
  interface Window {
    keeperModule: typeof import('../src/ui/keeper');
    tools: ReturnType<typeof makeTools>;
  }
}

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

// Not a whole number of pieces each way.
const sheet = { width: 170, height: 120, paper: 'cold' as const };

/** Runs in the page. */
function makeTools(sheet: { width: number; height: number; paper: 'cold' }) {
  type Stored = Map<string, unknown>;
  const memory = (stored: Stored) => ({
    write: async (changes: ReadonlyMap<string, unknown>) => {
      const copies = [...changes].map(([name, value]) => [name, structuredClone(value)] as const);
      for (const [name, value] of copies) {
        if (value === null) stored.delete(name);
        else stored.set(name, value);
      }
    },
    read: async (name: string) => structuredClone(stored.get(name)),
    names: async (start: string) => [...stored.keys()].filter((name) => name.startsWith(start)),
    protect: async () => true,
      used: async () => null,
  });

  /** Opens the painting in the storage, or starts one, as the lab does. */
  async function open(stored: Stored | null, on = sheet) {
    const { Keeper, openLast } = window.keeperModule;
    const files = memory(stored ?? new Map());
    const opened = stored?.size ? await openLast(files) : null;
    const canvas = document.createElement('canvas');
    const keeper = stored ? new Keeper(files) : null;
    let step = 0;
    let pieces = 0;
    const engine = window.engineModule.createEngine({
      auto: false,
      copyTo: keeper
        ? {
            did: (action) => {
              step = action.step;
              keeper.did(action);
            },
            begin: (copy) => {
              pieces = 0;
              keeper.begin(copy);
            },
            has: (index, version) => keeper.has(index, version),
            keep: async (piece) => {
              await keeper.keep(piece);
              pieces += 1;
            },
            end: () => keeper.end(),
          }
        : undefined,
    });
    await engine.start(canvas, on);
    if (opened) keeper!.resume(opened, on);
    else keeper?.startNew(on);
    engine.resize(sheet.width, sheet.height, 1);
    let again = 0;
    if (opened) {
      const { state, actions } = opened.painting;
      again = await engine.load(opened.painting);
      const last = actions.at(-1);
      step = last ? (last.kind === 'skip' ? last.to : last.step) : (state?.steps ?? 0);
      if (last?.kind === 'dry') step += 1; // it takes a step of its own
    }
    return { engine, canvas, keeper, opened, step, again, midCopy: () => keeper!.busy && pieces > 1 };
  }

  /** Waits until the graphics chip is done, so that pieces keep coming. */
  const breathe = async (canvas: HTMLCanvasElement) => {
    canvas.getContext('webgl2')!.readPixels(0, 0, 1, 1, WebGL2RenderingContext.RGBA, WebGL2RenderingContext.UNSIGNED_BYTE, new Uint8Array(4));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  const perform = (engine: WatercolorEngine, deed: Deed) => {
    if (deed.kind === 'begin') engine.beginStroke(deed.brush, deed.first);
    else if (deed.kind === 'add') engine.addSamples(deed.samples);
    else if (deed.kind === 'end') engine.endStroke();
    else if (deed.kind === 'dry') engine.dryNow();
    else if (deed.kind === 'drying') engine.setDryingSpeed(deed.multiplier);
    else if (deed.kind === 'tuning') engine.setTuning(deed.tuning);
    else if (deed.to < 0) engine.undo();
    else engine.redo();
  };

  const at = (x: number, y: number) => ({ x, y, tilt: 0.8, azimuth: 0, speed: 200, time: 0 });
  const line = (
    step: number,
    tool: 'brush' | 'water' | 'lift' | 'spatter',
    paintId: string,
    size: number,
    [x, y]: [number, number],
    [toX, toY]: [number, number],
  ): Action[] => [
    {
      step, kind: 'begin', first: at(x, y),
      brush: { tool, size, mix: paintId ? [{ paintId, amount: 1 }] : [], water: 0.8, load: 0.6 },
    },
    ...[1, 2, 3, 4, 5, 6].map((i): Action => ({
      step: step + i, kind: 'add', samples: [at(x + ((toX - x) * (i - 0.5)) / 6, y + ((toY - y) * (i - 0.5)) / 6), at(x + ((toX - x) * i) / 6, y + ((toY - y) * i) / 6)],
    })),
    { step: step + 6, kind: 'end' },
  ];

  /** How many color values differ, and by how much at most. */
  const apart = async (...pictures: [string, string]) => {
    const [one, two] = await Promise.all(
      pictures.map(async (source) => {
        const image = new Image();
        image.src = source;
        await image.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [image.width, image.height];
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      }),
    );
    let [many, most] = [0, 0];
    one!.forEach((value, i) => {
      const by = Math.abs(value - two![i]!);
      if (by > 0) many += 1;
      most = Math.max(most, by);
    });
    return { many, most };
  };

  /** Paints everything that was recorded on an empty sheet, until this step. */
  async function replay(stored: Stored, until: number) {
    const { actions } = (await window.keeperModule.openRecording(memory(stored)))!;
    const { path } = window.engineModule.pathOf([...actions, { kind: 'end', step: until }]);
    const { engine, canvas } = await open(null);
    let watched = 0;
    await engine.load({ size: sheet, state: null, pieces: [], actions: path }, (done) => (watched = done));
    engine.advance(0);
    if (watched < 0.98 || watched > 1) throw new Error(`Watched ${watched} of it.`);
    const picture = canvas.toDataURL();
    engine.stop();
    return picture;
  }

  return { memory, open, breathe, perform, line, apart, replay };
}

async function openPage(): Promise<Page> {
  const page = await browser.open('engineModule', 'engine/index.ts');
  await page.evaluate(
    `import('/FieldBook/src/ui/keeper.ts').then((module) => { window.keeperModule = module; })`,
  );
  await page.evaluate(`window.tools = (${makeTools.toString()})(${JSON.stringify(sheet)})`);
  return page;
}

describe('bringing a painting back', () => {
  it.each([
    ['six crashes', false],
    ['seven crashes around undo and redo', true],
  ])('ends with exactly the same picture after %s as without any', async (_, undoing) => {
    const page = await openPage();
    const result = await page.evaluate(async (undoing) => {
      const { open, breathe, perform, line } = window.tools;
      const undo = (step: number): Action => ({ step, kind: 'jump', to: -1, moment: 0 });
      const redo = (step: number): Action => ({ step, kind: 'jump', to: 1, moment: 0 });
      const settings: Action[] = [{ step: 0, kind: 'drying', multiplier: 5 }];
      const teal = line(0, 'brush', 'teal', 50, [-70, -40], [70, -40]);
      const rose = line(110, 'brush', 'rose', 44, [-60, 0], [60, -30]);
      const tuning: Action = { step: 200, kind: 'tuning', tuning: { edge: 0.9, grain: 1 } };
      const script: Action[] = undoing
        ? [
            ...settings, ...teal, ...rose,
            undo(170), // just after a copy that has the rose stroke
            tuning,
            redo(210),
            undo(330), // and one that stays undone
            ...line(360, 'spatter', 'indigo', 50, [-50, 40], [60, 45]),
            { step: 420, kind: 'dry' },
            ...line(440, 'lift', '', 40, [-80, -40], [60, 0]),
            ...line(480, 'brush', 'yellow', 60, [-60, 50], [70, -50]),
            undo(560),
            undo(561),
            undo(562),
            redo(600),
            redo(601),
            ...line(630, 'brush', 'violet', 24, [-80, 10], [80, 30]),
            undo(700),
            undo(701),
            ...line(720, 'brush', 'coral', 40, [-60, 40], [60, 20]),
          ]
        : [
            ...settings, ...teal, ...rose, tuning,
            ...line(330, 'water', '', 40, [-20, -20], [20, -10]),
            ...line(420, 'spatter', 'indigo', 50, [-50, 40], [60, 45]),
            { step: 560, kind: 'dry' },
            ...line(600, 'lift', '', 40, [-80, -40], [60, 0]),
            { step: 640, kind: 'drying', multiplier: 3 },
            ...line(660, 'brush', 'yellow', 60, [-60, 50], [70, -50]),
            ...line(900, 'brush', 'violet', 24, [-80, 10], [80, 30]),
          ];
      const end = undoing ? 780 : 1080; // the last strokes are still wet
      // Before the first copy, between copies, and halfway through one. With undo, right after
      // it, but never before a redo: what was undone cannot be redone after a crash.
      const crashes = undoing
        ? [
            { step: 12, midCopy: false }, { step: 160, midCopy: false }, { step: 212, midCopy: false },
            { step: 332, midCopy: false }, { step: 470, midCopy: false }, { step: 602, midCopy: false },
            { step: 702, midCopy: false },
          ]
        : [
            { step: 12, midCopy: false }, { step: 180, midCopy: false }, { step: 250, midCopy: true },
            { step: 580, midCopy: true }, { step: 700, midCopy: true }, { step: 960, midCopy: false },
          ];

      const run = async (stored: Map<string, unknown> | null) => {
        const log: string[] = [];
        let sheet = await open(stored);
        let { step } = sheet;
        let next = 0;
        let older = 0;
        let mostAgain = 0;
        let painting = false;
        const plan = stored ? [...crashes] : [];
        while (step < end) {
          for (; script[next] && script[next]!.step <= step; next += 1) {
            const deed = script[next]!;
            perform(sheet.engine, deed);
            if (deed.kind === 'dry') step += 1;
            painting = deed.kind === 'begin' || (painting && deed.kind !== 'end');
          }
          // Small steps until the next crash, so that it can happen right after undo.
          const soon = Math.max(1, (plan[0]?.step ?? end) - step);
          const count = Math.min(6, soon, end - step, (script[next]?.step ?? end) - step);
          sheet.engine.advance(count);
          step += count;
          if (!stored) continue;
          sheet.keeper!.flush();
          await breathe(sheet.canvas);
          const crash = plan[0];
          if (!crash || painting || step < crash.step || (crash.midCopy && !sheet.midCopy())) continue;
          // Everything is gone but the storage. The old keeper must not write there any more.
          plan.shift();
          stored = new Map(stored);
          sheet.engine.stop();
          const before = step;
          sheet = await open(stored);
          step = sheet.step;
          const { painting: saved, latest } = sheet.opened!;
          if (saved.state?.steps !== latest.copies.at(-1)!.state?.steps) older += 1;
          mostAgain = Math.max(mostAgain, sheet.again);
          log.push(`crash at ${before}, back at ${step}, copy of ${saved.state?.steps}, ${saved.pieces.length} pieces, ${saved.actions.filter(({ kind }) => kind === 'skip').length} skips`);
          if (sheet.opened!.bad > 0) log.push('BAD');
        }
        const { anyWet, secondsUntilDry } = sheet.engine.wetness();
        const wet = sheet.canvas.toDataURL();
        let replayed = '';
        if (stored) {
          await sheet.keeper!.close();
          const packed = [...stored.keys()].filter((name) => name.includes('/replay/strokes/')).length;
          if (packed < 1) log.push('BAD: nothing was packed');
          replayed = await window.tools.replay(stored, end);
        }
        sheet.engine.dryNow();
        sheet.engine.advance(200);
        return { log, wet, dry: sheet.canvas.toDataURL(), replayed, anyWet, secondsUntilDry, older, left: plan.length, mostAgain };
      };
      const calm = await run(null);
      const stormy = await run(new Map());
      return {
        log: stormy.log,
        left: stormy.left,
        older: stormy.older,
        mostAgain: stormy.mostAgain,
        wetSame: calm.wet === stormy.wet,
        drySame: calm.dry === stormy.dry,
        replaySame: calm.wet === stormy.replayed,
        wasWet: calm.anyWet && calm.wet !== calm.dry,
        time: calm.secondsUntilDry === stormy.secondsUntilDry,
      };
    }, undoing);
    console.log(result.log.join('\n'));
    expect(result, result.log.join('\n')).toMatchObject({
      left: 0, wetSame: true, drySame: true, replaySame: true, wasWet: true, time: true,
    });
    expect(result.log.join()).not.toContain('BAD');
    expect(result.mostAgain).toBeGreaterThan(0);
    // The hardest case: the newest copy still had the stroke that was undone.
    if (undoing) expect(result.older).toBeGreaterThan(0);
    await page.close();
  });

  it('puts a wet painting in the middle of a larger sheet, as if it had always been there', async () => {
    const page = await openPage();
    const result = await page.evaluate(async (paper) => {
      const { open, breathe, perform, line, apart } = window.tools;
      const small = { width: 300, height: 120, paper };
      const large = { ...small, height: small.height + 256 };
      // Away from the edge of the small sheet, where water has to stop. The last one crosses it.
      const script = [
        ...line(0, 'brush', 'teal', 30, [-130, -14], [130, 6]),
        ...line(60, 'brush', 'yellow', 26, [-10, 10], [50, -10]),
        // Undo makes a new copy at once: now with dry paint still on its way to the finished picture.
        ...line(80, 'brush', 'violet', 26, [-40, 10], [-10, -10]),
        { step: 100, kind: 'jump', to: -1, moment: 0 } as Action,
        { step: 100, kind: 'dry' } as Action,
        ...line(160, 'brush', 'rose', 30, [-40, 8], [50, 0]),
        ...line(280, 'spatter', 'indigo', 24, [-40, 0], [40, 0]),
        ...line(310, 'brush', 'coral', 50, [0, -20], [20, 170]),
      ];
      const end = 380;
      /** Closes at these steps. The sheet is large from the second opening on, or always. */
      const run = async (closings: number[], first: typeof small) => {
        let stored = new Map<string, unknown>();
        let now = await open(stored, first);
        let { step } = now;
        let next = 0;
        const log: string[] = [];
        while (step < end) {
          for (; script[next] && script[next]!.step <= step; next += 1) {
            perform(now.engine, script[next]!);
            if (script[next]!.kind === 'dry') step += 1;
          }
          now.engine.advance(1);
          step += 1;
          now.keeper!.flush();
          await breathe(now.canvas);
          if (step !== closings[0]) continue;
          closings.shift();
          stored = new Map(stored);
          now.engine.stop();
          now = await open(stored, large);
          step = now.step;
          const { size, state, pieces } = now.opened!.painting;
          log.push(
            `${size.height}, copy of ${state?.steps ?? 0}, ${state?.toFinish.length} on their way, ${pieces.length > 0}, ${now.opened!.bad}`,
          );
        }
        now.engine.resize(large.width, large.height, 1);
        const wet = now.canvas.toDataURL();
        now.engine.dryNow();
        now.engine.advance(200);
        const { paint } = now.engine.inspect();
        now.engine.undo();
        now.engine.advance(1);
        return { log, wet, paint, dry: now.canvas.toDataURL(), anyWet: now.engine.wetness().anyWet };
      };
      // Closed again before the large sheet has a copy of its own, and once more when it has.
      const grown = await run([150, 105, 350], small);
      const always = await run([], large);
      const { log, anyWet, paint } = grown;
      const looks = [await apart(grown.wet, always.wet), await apart(grown.dry, always.dry)];
      return { log, anyWet, paint, looks };
    }, sheet.paper);
    expect(result, JSON.stringify(result)).toMatchObject({ anyWet: true, paint: 0 });
    // Not to the last bit: on the small sheet the brush's place is rounded a little differently.
    for (const { many, most } of result.looks) {
      expect(most, JSON.stringify(result)).toBeLessThanOrEqual(3);
      expect(many, JSON.stringify(result)).toBeLessThan(400);
    }
    expect(result.log[0]).toContain('1 on their way');
    const heights = result.log.map((line) => line.split(', ')[0]);
    expect(heights, result.log.join('; ')).toEqual(['120', '120', '376']);
    expect(result.log.every((line) => line.endsWith('true, 0')), result.log.join('; ')).toBe(true);
    await page.close();
  });

  it('ends a stroke that was cut off, and comes back the same a second time', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, breathe, perform, line } = window.tools;
      const stored = new Map<string, unknown>();
      const first = await open(stored);
      for (const deed of line(0, 'brush', 'teal', 50, [-70, 0], [70, 0]).slice(0, 5)) {
        perform(first.engine, deed);
        first.engine.advance(1);
      }
      first.keeper!.flush();
      await breathe(first.canvas);
      const once = new Map(stored);
      first.engine.stop();
      const second = await open(once);
      const picture = second.canvas.toDataURL();
      const actions = second.opened!.painting.actions.map(({ kind }) => kind);
      second.keeper!.flush();
      await breathe(second.canvas);
      const twice = new Map(once);
      const third = await open(twice);
      return {
        actions,
        ended: third.opened!.painting.actions.at(-1)!.kind,
        same: third.canvas.toDataURL() === picture,
        wet: third.engine.wetness().anyWet,
      };
    });
    expect(result.actions).toEqual(['begin', 'add', 'add', 'add', 'add']);
    expect(result).toMatchObject({ ended: 'end', same: true, wet: true });
    await page.close();
  });

  it('says so when a painting cannot be put back, and stores nothing over it', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const deeds: string[] = [];
      let copies = 0;
      const engine = window.engineModule.createEngine({
        copyTo: {
          did: ({ kind }) => void deeds.push(kind),
          begin: () => void (copies += 1),
          has: () => false,
          keep: async () => {},
          end: async () => {},
        },
      });
      await engine.start(document.createElement('canvas'), { width: 170, height: 120, paper: 'cold' });
      engine.resize(170, 120, 1);
      const unreadable = { step: 0, kind: 'begin', brush: null } as unknown as Action;
      const failed = await engine
        .load({ size: { width: 170, height: 120 }, state: null, pieces: [], actions: [unreadable] })
        .then(() => false, () => true);
      for (const deed of window.tools.line(0, 'brush', 'teal', 50, [-50, 0], [50, 0])) {
        window.tools.perform(engine, deed);
      }
      for (let i = 0; i < 20; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      return { failed, deeds, copies };
    });
    expect(result).toEqual({ failed: true, deeds: [], copies: 0 });
    await page.close();
  });

  it('takes at most two steps in a frame, shows plain paper, and keeps strokes made meanwhile', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, perform, line } = window.tools;
      const stored = new Map<string, unknown>();
      const first = await open(stored);
      for (const deed of line(0, 'brush', 'teal', 50, [-70, 0], [70, 0])) {
        perform(first.engine, deed);
        first.engine.advance(1);
      }
      first.engine.advance(60);
      first.engine.setDryingSpeed(1); // so that the storage knows how far the paint got
      first.keeper!.flush();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const opened = await window.keeperModule.openLast(window.tools.memory(stored));
      first.engine.stop();

      const proto = WebGL2RenderingContext.prototype;
      const frames = new Map<unknown, Set<number>>();
      const original = proto.uniform1ui;
      proto.uniform1ui = function (place, step) {
        const now = document.timeline.currentTime;
        frames.set(now, (frames.get(now) ?? new Set()).add(step));
        return original.call(this, place, step);
      };
      const deeds: Action[] = [];
      const engine = window.engineModule.createEngine({
        copyTo: { did: (action) => void deeds.push(action), begin() {}, has: () => false, keep: async () => {}, end: async () => {} },
      });
      const canvas = document.createElement('canvas');
      await engine.start(canvas, { width: 170, height: 120, paper: 'cold' });
      engine.resize(170, 120, 1);
      const over = engine.load(opened!.painting);
      const context = document.createElement('canvas').getContext('2d')!;
      context.drawImage(canvas, 0, 0);
      const colors = new Set<string>();
      const { data } = context.getImageData(0, 0, 170, 120);
      for (let i = 0; i < data.length; i += 4) colors.add(data.slice(i, i + 3).join());
      const [stroke] = line(0, 'brush', 'rose', 30, [0, 50], [0, 50]);
      perform(engine, stroke!);
      engine.endStroke();
      const during = deeds.length;
      // Leaving the app halfway stops the work; it goes on afterwards.
      for (let i = 0; i < 4; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      engine.rest();
      const before = frames.size;
      for (let i = 0; i < 10; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      const resting = frames.size - before;
      engine.wake();
      const steps = await over;
      const most = Math.max(...[...frames.values()].map((each) => each.size));
      return { colors: [...colors], during, resting, steps, most, after: deeds.map(({ kind, step }) => [kind, step]) };
    });
    expect(result.colors).toEqual(['252,251,248']);
    expect(result).toMatchObject({ during: 0, resting: 0 });
    expect(result.most).toBeLessThanOrEqual(2);
    expect(result.steps).toBeGreaterThan(60);
    // Not written down again while coming back, and the new stroke comes after all that.
    expect(result.after).toEqual([['begin', result.steps], ['end', result.steps]]);
    await page.close();
  });
});
