// Goes back and forward through a wet painting, and compares every number of it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, WatercolorEngine } from '../src/engine';
import { startBrowser } from './browser';

declare global {
  interface Window {
    kit: ReturnType<typeof makeKit>;
  }
}

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

/** Runs in the page. Not a whole number of pieces each way. */
function makeKit() {
  const [width, height, detail] = [170, 120, 3];
  const proto = WebGL2RenderingContext.prototype;
  let made: WebGLTexture[] = [];
  const { createTexture } = proto;
  proto.createTexture = function () {
    const texture = createTexture.call(this);
    made.push(texture);
    return texture;
  };

  async function open(options: Parameters<typeof window.engineModule.createEngine>[0] = {}) {
    made = [];
    const canvas = document.createElement('canvas');
    const engine = window.engineModule.createEngine({ auto: false, ...options });
    await engine.start(canvas, { width, height, paper: 'cold' });
    engine.resize(width, height, 1);
    const own = made;
    const gl = canvas.getContext('webgl2')!;
    /** One number that changes when any number of the texture does. */
    const sum = (texture: number, by: number) => {
      const target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, own[texture]!, 0);
      const numbers = new Float32Array(width * height * by * by * 4);
      gl.readPixels(0, 0, width * by, height * by, gl.RGBA, gl.FLOAT, numbers);
      gl.deleteFramebuffer(target);
      let sum = 2166136261;
      for (const value of new Uint32Array(numbers.buffer)) sum = Math.imul(sum ^ value, 16777619);
      return sum;
    };
    /** The two sets of seven textures, and the finished picture, which is made after them and two more. */
    const look = () => {
      engine.advance(0); // draws the page
      return {
        sets: [0, 7].map((first) => Array.from({ length: 7 }, (_, i) => sum(first + i, 1)).join()),
        finished: sum(16, detail),
        picture: canvas.toDataURL(),
      };
    };
    return { canvas, engine, look };
  }

  type Look = Awaited<ReturnType<typeof open>>['look'] extends () => infer L ? L : never;
  const same = (a: Look, b: Look) =>
    a.finished === b.finished && a.picture === b.picture && a.sets.some((set) => b.sets.includes(set));

  const paints = ['teal', 'rose', 'indigo', 'yellow', 'violet', 'coral'];
  /** Stroke number `i`, all over the page, with every tool in its turn. */
  function stroke(engine: WatercolorEngine, i: number, steps = 12) {
    const tool = (['brush', 'brush', 'water', 'brush', 'lift', 'spatter'] as const)[i % 6]!;
    const at = (part: number) => ({
      x: -70 + part * 140,
      y: Math.sin(i * 2.4 + part) * 45,
      tilt: 0.8,
      azimuth: 0,
      speed: 200,
      time: 0,
    });
    const mix = tool === 'brush' || tool === 'spatter' ? [{ paintId: paints[i % 6]!, amount: 1 }] : [];
    engine.beginStroke({ tool, size: 16 + (i % 4) * 12, mix, water: 0.7, load: 0.6 }, at(0));
    for (const part of [0.3, 0.6, 1]) {
      engine.addSamples([at(part)]);
      engine.advance(1);
    }
    engine.endStroke();
    engine.advance(steps);
  }

  return { open, same, stroke };
}

async function openPage() {
  const page = await browser.open('engineModule', 'engine/index.ts');
  await page.evaluate(`window.kit = (${makeKit.toString()})()`);
  return page;
}

describe('undo and redo', () => {
  it('bring back exactly the same wet paint', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, same, stroke } = window.kit;
      const { engine, look } = await open();
      engine.setDryingSpeed(6); // so that some of it is wet, some damp and some finished
      const looks: ReturnType<typeof look>[] = [];
      const wetness: number[] = [];
      const see = () => {
        looks.push(look());
        wetness.push(engine.wetness().secondsUntilDry);
      };
      for (let i = 0; i < 8; i += 1) {
        see();
        stroke(engine, i, 20 + ((i * 53) % 170));
      }
      engine.dryNow();
      engine.advance(2);
      stroke(engine, 8);
      see();
      const wrong: string[] = [];
      const go = (way: 'undo' | 'redo', to: number) => {
        engine[way]();
        const now = look();
        if (!same(now, looks[to]!)) wrong.push(`${way} to ${to}`);
        // Both sets are filled, or old water would show up one step later.
        if (now.sets[0] !== now.sets[1]) wrong.push(`sets at ${to}`);
        if (engine.wetness().secondsUntilDry !== wetness[to]) wrong.push(`time at ${to}`);
      };
      engine.undo(); // the stroke after drying
      for (let to = 7; to >= 0; to -= 1) {
        go('undo', to);
        engine.advance(to % 3); // the paint moves on, but redo is not about that
      }
      const { back, forward } = engine.history();
      const blank = looks[0]!;
      for (let to = 1; to <= 7; to += 1) go('redo', to);
      engine.redo();
      go('redo', 8);
      const end = engine.history();
      engine.redo(); // nothing left to redo
      const still = same(look(), looks[8]!);
      return { wrong, back, forward, end, still, different: new Set(looks.map(({ picture }) => picture)).size, bare: blank.sets[0] === blank.sets[1] };
    });
    expect(result.wrong).toEqual([]);
    expect(result).toMatchObject({ back: 0, forward: 9, still: true, bare: true, different: 9 });
    expect(result.end).toMatchObject({ back: 9, forward: 0, working: false });
    await page.close();
  });

  it('reach more than twenty strokes back, also when only some are at hand', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, same, stroke } = window.kit;
      const { engine, look } = await open({ undoRoom: 50 });
      const looks = [];
      for (let i = 0; i < 24; i += 1) {
        looks.push(look());
        stroke(engine, i, 6 + ((i * 5) % 14));
      }
      looks.push(look());
      const start = engine.history();
      const wrong: string[] = [];
      let least = start.ready;
      for (let to = 23; to >= 0; to -= 1) {
        engine.undo();
        if (!same(look(), looks[to]!)) wrong.push(`undo to ${to}`);
        least = Math.min(least, engine.history().ready);
      }
      const { back, forward } = engine.history();
      for (let to = 1; to <= 24; to += 1) {
        engine.redo();
        if (!same(look(), looks[to]!)) wrong.push(`redo to ${to}`);
      }
      return { wrong, start, least, back, forward };
    });
    expect(result.wrong).toEqual([]);
    expect(result).toMatchObject({ back: 0, forward: 24 });
    expect(result.start.back).toBe(24);
    // Otherwise this test shows nothing about painting them again.
    expect(result.least).toBeLessThan(18);
    expect(result.start.megabytes).toBe(19);
    await page.close();
  });

  it('go on as if what was undone had never been painted', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, same, stroke } = window.kit;
      const run = async (undoRoom: number) => {
        const log: Action[] = [];
        const { engine, look } = await open({
          undoRoom,
          copyTo: { did: (action) => void log.push(action), begin() {}, has: () => true, keep: async () => {}, end: async () => {} },
        });
        engine.setDryingSpeed(4);
        for (let i = 0; i < 6; i += 1) stroke(engine, i, 30);
        engine.setTuning({ edge: 1, grain: 1 }); // the settings stay when the strokes go
        engine.undo();
        engine.undo();
        engine.advance(40);
        engine.setDryingSpeed(7);
        stroke(engine, 9);
        stroke(engine, 13);
        engine.undo();
        engine.undo();
        engine.undo();
        engine.redo();
        engine.advance(25);
        for (let i = 14; i < 22; i += 1) stroke(engine, i, 20);
        for (let i = 0; i < 6; i += 1) engine.undo(); // some of these are painted again
        stroke(engine, 23, 90);
        const wet = look();
        const time = engine.wetness().secondsUntilDry;
        const { back } = engine.history();
        engine.dryNow();
        engine.advance(200);
        return { log, wet, time, back, dry: look() };
      };
      const undone = await run(640);
      const tight = await run(24);
      // The same, without ever painting what was undone.
      const { path, whole } = window.engineModule.pathOf(undone.log);
      const { engine, look } = await open();
      await engine.load({ size: { width: 170, height: 120 }, state: null, pieces: [], actions: path.slice(0, path.findIndex(({ kind }) => kind === 'dry')) });
      const strokes = path.filter(({ kind }) => kind === 'begin').length;
      engine.advance(90);
      const time = engine.wetness().secondsUntilDry;
      const wet = look();
      engine.dryNow();
      engine.advance(200);
      return {
        whole, strokes,
        wet: same(wet, undone.wet),
        time: time === undone.time,
        dry: same(look(), undone.dry),
        tight: same(tight.wet, undone.wet) && same(tight.dry, undone.dry),
        tightBack: tight.back === undone.back,
        painted: undone.wet.picture !== undone.dry.picture,
      };
    });
    expect(result).toMatchObject({ whole: true, wet: true, time: true, dry: true, tight: true, tightBack: true, painted: true, strokes: 7 });
    await page.close();
  });

  it('let paint that had just dried join the finished picture', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, stroke } = window.kit;
      const run = async (undoing: boolean) => {
        const { engine, look } = await open();
        stroke(engine, 0);
        engine.dryNow();
        if (undoing) {
          // Begun in the same moment, before the dry paint could go anywhere.
          stroke(engine, 1, 200);
          engine.undo();
        }
        engine.advance(10);
        return { left: engine.inspect().paint, finished: look().finished };
      };
      const [plain, undone] = [await run(false), await run(true)];
      return { left: [plain.left, undone.left], same: plain.finished === undone.finished };
    });
    expect(result).toEqual({ left: [0, 0], same: true });
    await page.close();
  });

  it('keep up with somebody who taps faster than it can paint', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, stroke } = window.kit;
      const jumps: { step: number; to: number }[] = [];
      const { engine, canvas } = await open({
        undoRoom: 50,
        auto: true,
        copyTo: {
          did: (action) => void (action.kind === 'jump' && jumps.push(action)),
          begin() {}, has: () => true, keep: async () => {}, end: async () => {},
        },
      });
      const empty = canvas.toDataURL();
      for (let i = 0; i < 24; i += 1) stroke(engine, i, 10);
      const settle = async () => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        let calm = 0;
        for (const start = performance.now(); calm < 5 && performance.now() - start < 250_000; ) {
          calm = engine.history().working ? 0 : calm + 1;
          await frame();
        }
      };
      let waited = false;
      for (let i = 0; i < 24; i += 1) {
        engine.undo();
        waited ||= engine.history().working;
      }
      await settle();
      const back = { ...engine.history(), bare: canvas.toDataURL() === empty, wet: engine.wetness().anyWet };
      for (let i = 0; i < 24; i += 1) engine.redo();
      // This one comes after all that.
      const at = { x: 0, y: 0, tilt: 1, azimuth: 0, speed: 0, time: 0 };
      engine.beginStroke({ tool: 'brush', size: 40, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 }, at);
      engine.endStroke();
      await settle();
      return { waited, back, end: engine.history(), wet: engine.wetness().anyWet, jumps: jumps.length };
    });
    expect(result).toMatchObject({ waited: true, wet: true, jumps: 48 });
    expect(result.back).toMatchObject({ back: 0, forward: 24, bare: true, wet: false });
    expect(result.end).toMatchObject({ back: 25, forward: 0 });
    await page.close();
  });

  it('take a stroke that is still being painted along, and leave an empty page alone', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, same, stroke } = window.kit;
      const deeds: string[] = [];
      const { engine, look } = await open({
        copyTo: { did: ({ kind }) => void deeds.push(kind), begin() {}, has: () => true, keep: async () => {}, end: async () => {} },
      });
      engine.undo();
      engine.redo();
      const nothing = deeds.length;
      const empty = look();
      const at = (x: number) => ({ x, y: 0, tilt: 0.8, azimuth: 0, speed: 200, time: 0 });
      engine.beginStroke({ tool: 'brush', size: 40, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 }, at(-30));
      engine.addSamples([at(0)]);
      engine.undo();
      const gone = same(look(), empty);
      engine.addSamples([at(30)]); // the Pencil is still down
      engine.endStroke();
      engine.advance(5);
      const clean = !engine.wetness().anyWet;
      engine.redo();
      const back = engine.wetness().anyWet;
      stroke(engine, 1);
      return { nothing, gone, clean, back, deeds, history: engine.history() };
    });
    expect(result).toMatchObject({ nothing: 0, gone: true, clean: true, back: true });
    expect(result.deeds.slice(0, 5)).toEqual(['begin', 'add', 'end', 'jump', 'jump']);
    expect(result.history).toMatchObject({ back: 2, forward: 0 });
    await page.close();
  });

  it('paint a moment again in small parts, with the page left as it is, and keep new strokes', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const { open, stroke } = window.kit;
      const { engine, canvas } = await open({ undoRoom: 50, auto: true });
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      for (let i = 0; i < 24; i += 1) stroke(engine, i, 20);
      for (let i = 0; i < 4; i += 1) await frame();
      const proto = WebGL2RenderingContext.prototype;
      const frames = new Map<unknown, Set<number>>();
      const original = proto.uniform1ui;
      proto.uniform1ui = function (place, step) {
        if (engine.history().working) {
          const now = document.timeline.currentTime;
          frames.set(now, (frames.get(now) ?? new Set()).add(step));
        }
        return original.call(this, place, step);
      };
      let changed = false;
      let meanwhile = 0;
      const start = performance.now();
      while (engine.history().back > 0 && performance.now() - start < 250_000) {
        const before = canvas.toDataURL();
        engine.undo();
        if (!engine.history().working) continue;
        await frame();
        if (engine.history().working && canvas.toDataURL() !== before) changed = true;
        if (engine.history().working && meanwhile === 0 && engine.history().back > 1) {
          // Asked for while it is busy: done after it.
          const { back } = engine.history();
          engine.undo();
          while (engine.history().working) await frame();
          meanwhile = back - engine.history().back;
        }
        while (engine.history().working && performance.now() - start < 250_000) await frame();
      }
      const { back, forward } = engine.history();
      const most = Math.max(...[...frames.values()].map((each) => each.size));
      return { back, forward, meanwhile, most, frames: frames.size, changed };
    });
    expect(result).toMatchObject({ back: 0, forward: 24, changed: false });
    expect(result.meanwhile).toBeGreaterThan(0);
    expect(result.frames).toBeGreaterThan(0);
    expect(result.most).toBeLessThanOrEqual(2);
    await page.close();
  });
});
