// Runs the real engine in a real browser, with graphics done in software.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WatercolorEngine } from '../src/engine';
import { startBrowser } from './browser';

declare global {
  interface Window {
    engineModule: typeof import('../src/engine');
    engine: WatercolorEngine;
    picture(): string;
    stroke(paintId: string, from: [number, number], to: [number, number]): void;
  }
}

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

async function openEngine(drawBuffers?: number): Promise<Page> {
  const page = await browser.open('engineModule', 'engine/index.ts');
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
  it('takes a picture that matches the screen, while paint and strokes wait', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {

      const canvas = document.createElement('canvas');
      const own = window.engineModule.createEngine({ auto: false });
      // Two squares each way, and a part of one left over.
      await own.start(canvas, { width: 230, height: 190, paper: 'rough' });
      own.resize(230, 190, 3);
      const at = (x: number, y: number) => ({ x, y, tilt: 0.8, azimuth: 0, speed: 200, time: 0 });
      const paint = (paintId: string, [x, y]: [number, number], [toX, toY]: [number, number]) => {
        own.beginStroke({ tool: paintId ? 'brush' : 'water', size: 50, mix: paintId ? [{ paintId, amount: 1 }] : [], water: 0.8, load: 0.6 }, at(x, y));
        own.addSamples([at(toX, toY)]);
        own.advance(1);
        own.endStroke();
      };
      paint('rose', [-90, -70], [80, -50]);
      paint('teal', [-60, 60], [90, 70]);
      own.advance(60);
      paint('', [-80, 0], [80, 10]); // wet bare paper
      own.advance(30);

      const points = async (source: Blob | HTMLCanvasElement) => {
        const image = await createImageBitmap(source);
        const copy = document.createElement('canvas');
        [copy.width, copy.height] = [image.width, image.height];
        const context = copy.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, copy.width, copy.height);
      };
      /** Squares of eight pixels, because storing a picture as JPEG changes single ones. */
      const apart = (a: ImageData, b: ImageData) => {
        if (a.width !== b.width || a.height !== b.height) return 255;
        let most = 0;
        for (let y = 0; y + 8 <= a.height; y += 8) {
          for (let x = 0; x + 8 <= a.width; x += 8) {
            for (let c = 0; c < 3; c += 1) {
              let sum = 0;
              for (let i = 0; i < 64; i += 1) {
                const place = ((y + (i >> 3)) * a.width + x + (i % 8)) * 4 + c;
                sum += a.data[place]! - b.data[place]!;
              }
              most = Math.max(most, Math.abs(sum) / 64);
            }
          }
        }
        return most;
      };
      const take = async (options?: Parameters<typeof own.exportImage>[0], meanwhile = () => {}) => {
        let over = false;
        const made = own.exportImage(options).finally(() => (over = true));
        meanwhile();
        while (!over) {
          own.advance(0);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        return made;
      };

      // The picture leaves out what only helps while painting, so take that off the screen.
      own.setTuning({ wetShows: 0 });
      own.advance(0);
      const plain = await points(canvas);
      own.setTuning({ wetShows: 1 });
      own.advance(0);
      const shown = await points(canvas);
      own.showWetMap(true);
      const whole = await take();
      own.showWetMap(false);
      own.advance(0);
      const after = await points(canvas);

      const area = { x: 30, y: -20, width: 120, height: 80 };
      const some = await take({ area });
      own.setTuning({ wetShows: 0 });
      own.setView({ x: area.x, y: area.y, zoom: 1 });
      own.resize(area.width, area.height, 3);
      const close = await points(canvas);
      own.setView({ x: 0, y: 0, zoom: 1 });
      own.resize(230, 190, 3);
      const small = await take({ longEdge: 115 });

      // Strokes made meanwhile are painted afterwards. The second one would move the paint on.
      own.advance(0);
      const before = await points(canvas);
      const last = await take({}, () => {
        paint('indigo', [90, -60], [95, 60]);
        paint('indigo', [-60, 0], [60, 0]);
      });
      own.advance(1);
      return {
        aids: apart(plain, shown),
        whole: apart(await points(whole.file), plain),
        size: [whole.width, whole.height, whole.file.type],
        stood: apart(after, shown),
        area: apart(await points(some.file), close),
        areaSize: [some.width, some.height],
        smallSize: [small.width, small.height],
        steps: last.step - whole.step,
        without: apart(await points(last.file), before),
        withStroke: apart(await points(canvas), before),
      };
    });
    expect(result).toMatchObject({
      size: [690, 570, 'image/jpeg'], areaSize: [360, 240], smallSize: [115, 95], steps: 0, stood: 0,
    });
    expect(result.aids).toBeGreaterThan(8);
    expect(result.withStroke).toBeGreaterThan(60);
    expect(result.whole).toBeLessThan(4);
    expect(result.area).toBeLessThan(4);
    expect(result.without).toBeLessThan(4);
    await page.close();
  });

  it('smooths the steps of the grid along edges, and leaves washes, paper and speckle alone', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    const result = await page.evaluate(async () => {
      let left = 0;
      const paint = async (smooth: boolean) => {
        const proto = WebGL2RenderingContext.prototype;
        const original = proto.shaderSource;
        if (!smooth) {
          proto.shaderSource = function (shader: WebGLShader, text: string) {
            const without = text.replace('if (edge <= 0.0)', 'if (true)');
            if (without !== text) left += 1;
            original.call(this, shader, without);
          };
        }
        const canvas = document.createElement('canvas');
        const own = window.engineModule.createEngine({ auto: false });
        await own.start(canvas, { width: 200, height: 140, paper: 'cold' });
        proto.shaderSource = original;
        own.resize(200, 140, 3);
        own.setDryingSpeed(15);
        const at = (x: number, y: number, speed: number) => ({ x, y, tilt: 0.8, azimuth: 0, speed, time: 0 });
        const line = (paintId: string, x: number, toX: number, speed: number, load = 0.6) => {
          own.beginStroke({ tool: 'brush', size: 50, mix: [{ paintId, amount: 1 }], water: 0.7, load }, at(x, -50, speed));
          for (let i = 1; i <= 8; i += 1) {
            own.addSamples([at(x + ((toX - x) * i) / 8, -50 + (100 * i) / 8, speed)]);
            own.advance(1);
          }
          own.endStroke();
        };
        line('teal', -65, -35, 200);
        line('rose', 0, 30, 200, 0.12); // a light tint
        line('umber', 70, 70, 2600); // so fast that the paint only catches the bumps of the paper
        own.advance(170);
        own.dryNow();
        own.advance(30);
        const copy = document.createElement('canvas');
        [copy.width, copy.height] = [canvas.width, canvas.height];
        const context = copy.getContext('2d')!;
        const shot = () => {
          context.drawImage(canvas, 0, 0);
          return context.getImageData(0, 0, copy.width, copy.height);
        };
        const shown = shot();
        own.setTuning({ relief: 0 }); // the bumps of the paper would disturb measuring a pale outline
        own.advance(0);
        const flat = shot();
        own.stop();
        return { data: shown.data, width: shown.width, flat };
      };
      const before = await paint(false);
      const after = await paint(true);
      const { width } = after;

      /** How much the left outline of a stroke jumps about from row to row, in pixels. */
      const jumps = ({ flat: { data } }: typeof before, from: number, color: number, limit: number) => {
        const outline: number[] = [];
        for (let y = 120; y < 300; y += 1) {
          const light = (x: number) => data[(y * width + x) * 4 + color]!;
          let x = from + Math.round((y - 60) * 0.3);
          while (x < width - 1 && light(x) >= limit) x += 1;
          outline.push(x - (limit - light(x)) / Math.max(1, light(x - 1) - light(x)));
        }
        let sum = 0;
        for (let i = 1; i + 1 < outline.length; i += 1) {
          sum += Math.abs(outline[i + 1]! - 2 * outline[i]! + outline[i - 1]!);
        }
        return sum / (outline.length - 2);
      };
      /** How far apart the two are here, on average and at most. */
      const apart = (x: number, y: number, wide: number, tall: number) => {
        let sum = 0;
        let most = 0;
        for (let row = y; row < y + tall; row += 1) {
          for (let i = (row * width + x) * 4; i < (row * width + x + wide) * 4; i += 1) {
            const by = Math.abs(after.data[i]! - before.data[i]!);
            sum += by;
            most = Math.max(most, by);
          }
        }
        return { mean: sum / (wide * tall * 4), most };
      };
      const pixel = (x: number, y: number) => [...after.data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];
      return {
        left,
        teal: [jumps(before, 0, 0, 160), jumps(after, 0, 0, 160)],
        pale: [jumps(before, 205, 1, 240), jumps(after, 205, 1, 240)],
        wash: apart(130, 180, 40, 60),
        paper: apart(5, 150, 40, 250),
        speckle: apart(470, 120, 80, 180),
        inWash: pixel(150, 210),
      };
    });

    expect(result.left).toBe(1);
    expect(result.inWash[0]).toBeLessThan(120); // the measured places are where the paint is
    for (const [before, after] of [result.teal, result.pale] as [number, number][]) {
      expect(before).toBeGreaterThan(0.15);
      expect(after).toBeLessThan(before * 0.65); // the outline itself is not straight either
    }
    expect(result.wash.most).toBeLessThanOrEqual(3); // of 255, and hardly anywhere
    expect(result.wash.mean).toBeLessThan(0.05);
    expect(result.paper.mean).toBeLessThan(0.1);
    expect(result.speckle.mean).toBeGreaterThan(0); // so there is speckle there
    expect(result.speckle.mean).toBeLessThan(4);
    await page.close();
  });

  it('keeps the ends of strokes rounder than their sides, so they get no square corners', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    const result = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      const own = window.engineModule.createEngine({ auto: false });
      const [width, height] = [640, 260];
      await own.start(canvas, { width, height, paper: 'smooth' });
      own.resize(width, height, 1);
      own.setTuning({ relief: 0 });
      const strokes: { x: number; from: number; to: number }[] = [];
      for (const from of [38, 168]) for (let i = 0; i < 8; i += 1) strokes.push({ x: 40 + i * 80, from, to: from + 54 });
      for (const { x, from, to } of strokes) {
        const at = (y: number) => ({
          x: x - width / 2, y: y - height / 2, tilt: 0.8, azimuth: 0, speed: 200, time: 0,
        });
        own.beginStroke({ tool: 'brush', size: 60, mix: [{ paintId: 'indigo', amount: 1 }], water: 0.7, load: 0.6 }, at(from));
        own.addSamples([1, 2, 3, 4, 5, 6].map((i) => at(from + ((to - from) * i) / 6)));
        own.endStroke();
        own.advance(1);
      }
      const copy = document.createElement('canvas');
      Object.assign(copy, { width, height });
      const context = copy.getContext('2d')!;
      context.drawImage(canvas, 0, 0);
      own.stop();
      const { data } = context.getImageData(0, 0, width, height);

      /** How far the paint reaches from here in this direction. */
      const reach = (x: number, y: number, angle: number) => {
        let far = 10;
        const painted = () => {
          const place = Math.round(y + Math.sin(angle) * far - 0.5) * width + Math.round(x + Math.cos(angle) * far - 0.5);
          return data[place * 4]! < 170;
        };
        while (far < 45 && painted()) far += 0.25;
        return far;
      };
      const spread = (list: number[]) => {
        const mean = list.reduce((sum, one) => sum + one, 0) / list.length;
        return Math.sqrt(list.reduce((sum, one) => sum + (one - mean) ** 2, 0) / list.length);
      };
      const sides: number[] = [];
      const ends: number[] = [];
      for (const { x, from, to } of strokes) {
        for (let y = from + 4; y < to - 4; y += 2) sides.push(reach(x, y, 0), reach(x, y, Math.PI));
        for (let turn = -0.8; turn <= 0.8; turn += 0.08) {
          ends.push(reach(x, to, Math.PI / 2 + turn), reach(x, from, -Math.PI / 2 + turn));
        }
      }
      return { sides: spread(sides), ends: spread(ends) };
    });
    expect(result.sides).toBeGreaterThan(1.4); // edges still look made by hand
    expect(result.ends).toBeGreaterThan(0.4);
    expect(result.ends).toBeLessThan(result.sides * 0.65);
    await page.close();
  });

  it('says so when a picture cannot be made, because the graphics went or the sheet was closed', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const { engine } = window;
      const said = (made: Promise<unknown>) => made.then(() => 'made', (error: Error) => error.message);
      const [first, second] = [said(engine.exportImage()), said(engine.exportImage())];
      engine.advance(0);
      engine.loseGraphics();
      return [await first, await second, await said(engine.exportImage())];
    });
    expect(new Set(result)).toEqual(new Set(['The picture could not be made. Your painting is safe.']));
    await page.close();
  });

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
  });

  it('gives the same picture for the same strokes, on simpler graphics chips too', async () => {
    const pages = await Promise.all([openEngine(), openEngine(4)]);
    const [one, two] = await Promise.all(pages.map((page) => page.evaluate(paintSomething)));
    // Not toBe: a failure would print the whole picture.
    expect(two === one).toBe(true);
    const third = await openEngine();
    const again = await third.evaluate(paintSomething);
    expect(again === one).toBe(true);
    await Promise.all([...pages, third].map((page) => page.close()));
  });

  it('paints the same on a larger sheet, with the same paper under it', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const paintOn = async (height: number) => {
        const canvas = document.createElement('canvas');
        const engine = window.engineModule.createEngine({ auto: false });
        await engine.start(canvas, { width: 160, height, paper: 'rough' });
        engine.resize(160, 128, 2);
        const pixels = () => {
          const copy = document.createElement('canvas');
          [copy.width, copy.height] = [canvas.width, canvas.height];
          const context = copy.getContext('2d')!;
          context.drawImage(canvas, 0, 0);
          return context.getImageData(0, 0, copy.width, copy.height).data;
        };
        const looks: Uint8ClampedArray[] = [pixels()];
        for (const [paintId, y, speed] of [['teal', -14, 200], ['rose', 8, 200], ['', 0, 200], ['indigo', 12, 1500]] as const) {
          const at = (x: number) => ({ x, y: y - x / 8, tilt: 0.6, azimuth: 0, speed, time: 0 });
          const mix = paintId ? [{ paintId, amount: 1 }] : [];
          engine.beginStroke({ tool: paintId ? 'brush' : 'water', size: 36, mix, water: 0.8, load: 0.6 }, at(-50));
          engine.addSamples([at(0), at(50)]);
          engine.endStroke();
          engine.advance(40);
          looks.push(pixels());
          if (paintId !== 'rose') continue;
          engine.dryNow();
          engine.advance(70);
          looks.push(pixels());
        }
        engine.stop();
        return looks;
      };
      const [small, large] = [await paintOn(128), await paintOn(384)];
      return small.map((look, i) => {
        let [most, many] = [0, 0];
        look.forEach((value, k) => {
          const by = Math.abs(value - large[i]![k]!);
          most = Math.max(most, by);
          if (by > 0) many += 1;
        });
        return { most, many };
      });
    });
    // Not to the last bit: the brush's place is rounded a little differently.
    for (const { most, many } of result) {
      expect(most, JSON.stringify(result)).toBeLessThanOrEqual(3);
      expect(many, JSON.stringify(result)).toBeLessThan(400);
    }
    await page.close();
  });

  it('draws only the wet parts anew, and leaves nothing old beside them, also zoomed and moved', async () => {
    const page = await openEngine();
    const same = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      const engine = window.engineModule.createEngine();
      await engine.start(canvas, { width: 160, height: 384, paper: 'cold' });
      const view = { x: 13, y: 110, zoom: 2.3 };
      engine.setView(view);
      engine.resize(160, 128, 1);
      engine.setDryingSpeed(40);
      const at = (x: number) => ({ x, y: 110 + x / 5, tilt: 0.6, azimuth: 0, speed: 200, time: 0 });
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      for (let i = 0; i < 5; i += 1) await frame();
      const blank = canvas.toDataURL();
      engine.beginStroke({ tool: 'brush', size: 30, mix: [{ paintId: 'teal', amount: 1 }], water: 0.7, load: 0.6 }, at(-20));
      engine.addSamples([at(30)]);
      engine.endStroke();
      do await frame();
      while (engine.wetness().anyWet);
      let picture = '';
      for (let calm = 0; calm < 40; calm += 1) {
        await frame();
        const now = canvas.toDataURL();
        if (now !== picture) calm = 0;
        picture = now;
      }
      engine.setView(view); // draws all of it
      for (let i = 0; i < 5; i += 1) await frame();
      return { all: canvas.toDataURL() === picture, painted: picture !== blank };
    });
    expect(same).toEqual({ all: true, painted: true });
    await page.close();
  });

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
  });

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
  });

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
  });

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
  });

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
  });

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
  });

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
  });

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
  });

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
  });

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
  });
});
