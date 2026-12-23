// Runs the real engine in a real browser, with graphics done in software.
import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WatercolorEngine } from '../src/engine';

declare global {
  interface Window {
    engineModule: typeof import('../src/engine');
    engine: WatercolorEngine;
    picture(): string;
    stroke(paintId: string, from: [number, number], to: [number, number]): void;
  }
}

const installed = '/opt/pw-browsers/chromium';
let server: ViteDevServer;
let browser: Browser;

beforeAll(async () => {
  server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  browser = await chromium.launch({
    ...(existsSync(installed) ? { executablePath: installed } : { channel: 'chrome' }),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function openEngine(drawBuffers?: number): Promise<Page> {
  const page = await browser.newPage();
  const { port } = server.httpServer!.address() as { port: number };
  await page.goto(`http://127.0.0.1:${port}/FieldBook/index.html`);
  // As text, because Vitest rewrites imports it can see.
  await page.evaluate(
    `import('/FieldBook/src/engine/index.ts').then((module) => { window.engineModule = module; })`,
  );
  await page.evaluate(async (limit) => {
    if (limit) {
      const proto = WebGL2RenderingContext.prototype;
      const original = proto.getParameter;
      proto.getParameter = function (name: number) {
        return name === this.MAX_DRAW_BUFFERS ? limit : original.call(this, name);
      };
    }
    const { createEngine } = window.engineModule;
    const canvas = document.createElement('canvas');
    const engine = createEngine({ auto: false });
    await engine.start(canvas, { width: 160, height: 128, paper: 'cold' });
    engine.resize(160, 128, 1);
    window.engine = engine;
    window.picture = () => canvas.toDataURL();
    window.stroke = (paintId, [x, y], [toX, toY]) => {
      const mix = paintId ? [{ paintId, amount: 1 }] : [];
      const at = (t: number) => ({
        x: x + (toX - x) * t, y: y + (toY - y) * t, tilt: 0.8, azimuth: 0, speed: 200, time: 0,
      });
      engine.beginStroke(
        { tool: paintId ? 'brush' : 'water', size: 50, mix, water: 0.8, load: 0.6 },
        at(0),
      );
      for (let i = 1; i <= 10; i += 1) {
        engine.addSamples([at(i / 10)]);
        engine.advance(1);
      }
      engine.endStroke();
    };
  }, drawBuffers);
  return page;
}

const paintSomething = () => {
  window.stroke('teal', [-40, -20], [40, -10]);
  window.stroke('yellow', [-10, -40], [10, 40]);
  window.engine.advance(200);
  return window.picture();
};

describe('the engine in a browser', () => {
  it('neither makes nor loses paint while it flows, and stays within limits', async () => {
    const page = await openEngine();
    await page.evaluate(paintSomething);
    const before = await page.evaluate(() => window.engine.inspect());
    await page.evaluate(() => window.engine.advance(600));
    const after = await page.evaluate(() => window.engine.inspect());
    expect(before.paint).toBeGreaterThan(1000);
    expect(Math.abs(after.paint / before.paint - 1)).toBeLessThan(0.01);
    expect(after.water).toBeLessThan(before.water);
    expect(before.mostWater).toBeLessThanOrEqual(4);
    expect(before.valid && after.valid).toBe(true);
    await page.close();
  }, 60_000);

  it('gives the same picture for the same strokes, on simpler graphics chips too', async () => {
    const pages = await Promise.all([openEngine(), openEngine(4)]);
    const [one, two] = await Promise.all(pages.map((page) => page.evaluate(paintSomething)));
    // Not toBe: a failure would print the whole picture.
    expect(two === one).toBe(true);
    const third = await openEngine();
    const again = await third.evaluate(paintSomething);
    expect(again === one).toBe(true);
    await Promise.all([...pages, third].map((page) => page.close()));
  }, 60_000);

  it('dries completely, keeps the picture and leaves nothing on the wet layer', async () => {
    const page = await openEngine();
    const result = await page.evaluate((paint) => {
      const blank = window.picture();
      window.engine.setDryingSpeed(8);
      new Function(`(${paint})()`)();
      window.engine.advance(900);
      const picture = window.picture();
      const amounts = window.engine.inspect();
      const wet = window.engine.wetness().anyWet;
      window.engine.advance(60);
      return { amounts, wet, changed: picture !== blank, still: window.picture() === picture };
    }, paintSomething.toString());
    expect(result).toMatchObject({ wet: false, changed: true, still: true });
    expect(result.amounts).toMatchObject({ water: 0, paint: 0, valid: true });
    await page.close();
  }, 60_000);

  it('dries at once when told to, and lifting takes paint off dry paper', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const { engine } = window;
      const brightness = async () => {
        const image = new Image();
        image.src = window.picture();
        await image.decode();
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const [r, g, b] = context.getImageData(80, 64, 1, 1).data;
        return r! + g! + b!;
      };
      const paper = await brightness();
      window.stroke('indigo', [-40, 0], [40, 0]);
      engine.dryNow();
      engine.advance(70);
      const wet = engine.wetness().anyWet;
      const painted = await brightness();
      const at = (y: number) => ({ x: 0, y, tilt: 1, azimuth: 0, speed: 200, time: 0 });
      engine.beginStroke({ tool: 'lift', size: 40, mix: [], water: 0, load: 0 }, at(-20));
      engine.addSamples([at(20)]);
      engine.advance(1);
      engine.endStroke();
      const lifted = await brightness();
      const { valid } = engine.inspect();
      return { paper, wet, painted, lifted, valid };
    });
    expect(result.wet).toBe(false);
    expect(result.valid).toBe(true);
    expect(result.painted).toBeLessThan(result.paper - 200);
    expect(result.lifted).toBeGreaterThan(result.painted + 80);
    expect(result.lifted).toBeLessThan(result.paper);
    await page.close();
  }, 60_000);

  it('keeps clean water in sight until the paper is dry', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const { engine } = window;
      const paper = window.picture();
      // How much darker the middle is than dry paper, out of 765.
      const tone = async (picture: string) => {
        const image = new Image();
        image.src = picture;
        await image.decode();
        const context = document.createElement('canvas').getContext('2d')!;
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(70, 54, 20, 20);
        return data.reduce((sum, value, i) => sum + (i % 4 < 3 ? value : 0), 0) / 400;
      };
      const dry = await tone(paper);
      const look = async () => dry - (await tone(window.picture()));
      window.stroke('', [-40, 0], [40, 0]);
      engine.advance(120);
      const fresh = await look();
      engine.setDryingSpeed(4);
      engine.advance(420); // 28 seconds of drying: hardly any water left, still damp
      const later = await look();
      const wet = engine.wetness().anyWet;
      engine.advance(500);
      return { fresh, later, wet, back: window.picture() === paper };
    });
    expect(result.fresh).toBeGreaterThan(25);
    expect(result.later).toBeGreaterThan(8);
    expect(result).toMatchObject({ wet: true, back: true });
    await page.close();
  }, 60_000);

  it('never lets the wet tone change the color of paint, also not of a pale wash', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const { engine } = window;
      const look = async (wetShows: number) => {
        engine.setTuning({ wetShows });
        engine.advance(0);
        const image = new Image();
        image.src = window.picture();
        await image.decode();
        const context = document.createElement('canvas').getContext('2d')!;
        context.drawImage(image, 0, 0);
        const at = (x: number, y: number) => [...context.getImageData(x, y, 8, 8).data];
        return { paint: at(76, 90), paper: at(76, 28) };
      };
      window.stroke('', [-40, -30], [40, -30]);
      window.stroke('', [-40, 30], [40, 30]);
      const at = (x: number) => ({ x, y: 30, tilt: 0.8, azimuth: 0, speed: 200, time: 0 });
      engine.beginStroke(
        { tool: 'brush', size: 40, mix: [{ paintId: 'yellow', amount: 1 }], water: 0.8, load: 0.12 },
        at(-30),
      );
      engine.addSamples([at(30)]);
      engine.advance(60);
      engine.endStroke();
      const [shown, hidden] = [await look(1), await look(0)];
      const most = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
      return { paint: most(shown.paint, hidden.paint), paper: most(shown.paper, hidden.paper) };
    });
    expect(result.paint).toBe(0);
    expect(result.paper).toBeGreaterThan(10);
    await page.close();
  }, 60_000);

  it('shows the wet map without touching the painting', async () => {
    const page = await openEngine();
    const same = await page.evaluate(() => {
      window.stroke('teal', [-40, 0], [40, 0]);
      const before = window.picture();
      window.engine.showWetMap(true);
      window.engine.advance(0);
      const map = window.picture();
      window.engine.showWetMap(false);
      window.engine.advance(0);
      return { differs: map !== before, back: window.picture() === before };
    });
    expect(same).toEqual({ differs: true, back: true });
    await page.close();
  }, 60_000);

  it.each([
    ['in one go', undefined],
    ['in two halves', 4],
  ])('takes at most two steps in a frame, drawing each %s', async (_, drawBuffers) => {
    const page = await openEngine(drawBuffers);
    const steps = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype;
      // Which steps ran in each frame. A step drawn in two halves sets its number twice.
      const frames = new Map<unknown, Set<number>>();
      const original = proto.uniform1ui;
      proto.uniform1ui = function (place, step) {
        const now = document.timeline.currentTime;
        frames.set(now, (frames.get(now) ?? new Set()).add(step));
        return original.call(this, place, step);
      };
      const engine = window.engineModule.createEngine();
      await engine.start(document.createElement('canvas'), { width: 160, height: 128, paper: 'cold' });
      engine.resize(160, 128, 1);
      engine.beginStroke(
        { tool: 'brush', size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 },
        { x: 0, y: 0, tilt: 1, azimuth: 0, speed: 0, time: 0 },
      );
      engine.endStroke();
      // The engine waits while the graphics chip is behind, so go on until enough has happened.
      const done = () => [...frames.values()].reduce((sum, steps) => sum + steps.size, 0) >= 20;
      for (let i = 0; i < 1200 && !(i >= 30 && done()); i += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (i % 10 === 0) {
          const start = performance.now();
          while (performance.now() - start < 120); // the page is stuck for a while
        }
      }
      engine.stop();
      const counts = [...frames.values()].map((steps) => steps.size);
      return { most: Math.max(...counts), total: counts.reduce((a, b) => a + b, 0) };
    });
    expect(steps.total).toBeGreaterThan(5);
    expect(steps.most).toBeLessThanOrEqual(2);
    await page.close();
  }, 60_000);

  it('leaves the graphics alone in the background, and keeps the wet painting', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype;
      const order: string[] = [];
      const times: number[] = [];
      for (const name of ['drawArraysInstanced', 'finish'] as const) {
        const original = proto[name] as (...args: unknown[]) => void;
        (proto as unknown as Record<string, unknown>)[name] = function (...args: unknown[]) {
          order.push(name);
          times.push(performance.now());
          return original.apply(this, args);
        };
      }
      const frames = async (count: number) => {
        for (let i = 0; i < count; i += 1) await new Promise((r) => requestAnimationFrame(r));
      };
      const problems: string[] = [];
      const engine = window.engineModule.createEngine({ onProblem: (text) => problems.push(text) });
      const canvas = document.createElement('canvas');
      await engine.start(canvas, { width: 160, height: 128, paper: 'cold' });
      engine.resize(160, 128, 1);
      engine.beginStroke(
        { tool: 'brush', size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 },
        { x: 0, y: 0, tilt: 1, azimuth: 0, speed: 0, time: 0 },
      );
      engine.endStroke();
      await frames(40);
      engine.rest();
      const last = order.at(-1);
      const before = order.length;
      await frames(20);
      const during = order.length - before;
      const wet = engine.wetness().anyWet;
      // The chip gets a moment to come back too. A stroke made meanwhile is kept.
      const brush = { tool: 'brush', size: 40, mix: [{ paintId: 'coral', amount: 1 }], water: 1, load: 1 } as const;
      const paintBefore = engine.inspect().paint;
      const back = performance.now();
      engine.wake();
      engine.beginStroke({ ...brush, mix: [...brush.mix] }, { x: 40, y: 30, tilt: 1, azimuth: 0, speed: 0, time: 0 });
      engine.endStroke();
      await new Promise((r) => setTimeout(r, 700));
      await frames(20);
      const after = order.length - before;
      const calm = times[before]! - back;
      const kept = engine.inspect().paint > paintBefore * 1.2;
      // The graphics vanish in the background without a word.
      engine.rest();
      proto.isContextLost = () => true;
      engine.wake();
      return { last, during, wet, calm, kept, after, problems: problems.length };
    });
    expect(result).toMatchObject({ last: 'finish', during: 0, wet: true, kept: true, problems: 1 });
    expect(result.after).toBeGreaterThan(0);
    expect(result.calm).toBeGreaterThan(450);
    await page.close();
  }, 60_000);

  it('gives all its graphics memory back, and a new sheet looks like the first', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype;
      let textures = 0;
      const { createTexture, deleteTexture } = proto;
      proto.createTexture = function () {
        textures += 1;
        return createTexture.call(this);
      };
      proto.deleteTexture = function (texture) {
        textures -= 1;
        return deleteTexture.call(this, texture);
      };
      const papers = ['rough', 'smooth', 'cold', 'rough'] as const;
      const pictures: string[] = [];
      const kept: number[] = [];
      const lost: boolean[] = [];
      for (const paper of papers) {
        const canvas = document.createElement('canvas');
        const engine = window.engineModule.createEngine({ auto: false });
        await engine.start(canvas, { width: 160, height: 128, paper });
        engine.resize(160, 128, 1);
        engine.beginStroke(
          { tool: 'brush', size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 },
          { x: 0, y: 0, tilt: 1, azimuth: 0, speed: 0, time: 0 },
        );
        engine.endStroke();
        engine.advance(40);
        pictures.push(canvas.toDataURL());
        engine.stop();
        kept.push(textures);
        await new Promise((resolve) => setTimeout(resolve, 20));
        lost.push(canvas.getContext('webgl2')!.isContextLost());
      }
      return { kept, lost, repeats: pictures[0] === pictures[3], differs: pictures[0] !== pictures[1] };
    });
    expect(result).toEqual({
      kept: [0, 0, 0, 0],
      lost: [true, true, true, true],
      repeats: true,
      differs: true,
    });
    await page.close();
  }, 60_000);

  it('never asks the graphics chip for anything back while painting', async () => {
    const page = await openEngine();
    const asked = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>;
      const names: string[] = [];
      for (const name of ['readPixels', 'getBufferSubData', 'copyTexImage2D']) {
        const original = proto[name] as (...args: unknown[]) => unknown;
        proto[name] = function (...args: unknown[]) {
          names.push(name);
          return original.apply(this, args);
        };
      }
      window.stroke('teal', [-40, 0], [40, 0]);
      window.engine.wetness();
      window.engine.advance(200);
      window.engine.dryNow();
      window.engine.advance(100);
      return names;
    });
    expect(asked).toEqual([]);
    await page.close();
  }, 60_000);

  it('never loses sight of wet paint, also in deep puddles and blooms', async () => {
    const page = await openEngine();
    const looks = await page.evaluate(async () => {
      const engine = window.engineModule.createEngine({ auto: false });
      await engine.start(document.createElement('canvas'), { width: 224, height: 160, paper: 'smooth' });
      const mark = (tool: 'brush' | 'water', size: number, x: number, y: number, toX: number, water: number) => {
        const at = (px: number) => ({ x: px, y, tilt: 1, azimuth: 0, speed: 100, time: 0 });
        const mix = tool === 'brush' ? [{ paintId: 'indigo', amount: 1 }] : [];
        engine.beginStroke({ tool, size, mix, water, load: 0.6 }, at(x));
        for (let i = 1; i <= 6; i += 1) {
          engine.addSamples([at(x + ((toX - x) * i) / 6)]);
          engine.advance(1);
        }
        engine.endStroke();
      };
      const found: { stray: number; wet: boolean; water: number }[] = [];
      const look = () => {
        const { stray, water } = engine.inspect();
        found.push({ stray, water, wet: engine.wetness().anyWet });
      };
      for (let i = 0; i < 6; i += 1) mark('water', 50, -70, -40, -40, 1); // a deep puddle
      mark('brush', 6, 40, -50, 90, 0.6); // a fine line
      for (let i = 0; i < 3; i += 1) {
        engine.advance(400);
        look();
      }
      engine.setDryingSpeed(4);
      mark('brush', 40, -60, 45, 60, 0.7); // a wash that is almost dry gets a drop of water
      engine.advance(700);
      look();
      mark('water', 20, 0, 45, 1, 1);
      engine.setDryingSpeed(1);
      for (let i = 0; i < 3; i += 1) {
        engine.advance(300);
        look();
      }
      engine.setDryingSpeed(20);
      engine.advance(800);
      const end = engine.inspect();
      return { found, end, wet: engine.wetness().anyWet };
    });
    expect(looks.found.map(({ stray }) => stray)).toEqual(looks.found.map(() => 0));
    expect(looks.found[0]!.water).toBeGreaterThan(500);
    expect(looks.wet).toBe(false);
    expect(looks.end).toMatchObject({ water: 0, paint: 0, stray: 0, valid: true });
    await page.close();
  }, 120_000);
});
