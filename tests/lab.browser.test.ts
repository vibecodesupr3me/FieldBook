// The lab as the owner uses it: paint, lose everything, and find the painting back.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startBrowser } from './browser';

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

const said = (page: Page) => page.locator('[role=status]').innerText();
const picture = (page: Page) => page.evaluate(() => document.querySelector('canvas')!.toDataURL());
const until = (page: Page, text: string, place = '[role=status]') =>
  page.waitForFunction(
    ([where, what]) => document.querySelector(where!)?.textContent?.includes(what!),
    [place, text],
    { timeout: 100_000 },
  );

/** Waits until nothing moves any more, then gives the picture. */
async function stillPicture(page: Page) {
  let last = '';
  for (const start = Date.now(); Date.now() - start < 100_000; ) {
    const now = await picture(page);
    if (now === last) return now;
    last = now;
    await page.waitForTimeout(700);
  }
  throw new Error('The picture never came to rest.');
}

describe('the lab', () => {
  it('brings the painting back after closing and after losing the graphics', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.setViewportSize({ width: 470, height: 678 });
    const lab = new URL('lab/index.html', page.url()).href;
    await page.goto(lab);
    await until(page, 'Dry. Saved', '.lab-status');
    const blank = await picture(page);
    await page.getByRole('button', { name: 'Coral' }).click();
    await page.mouse.move(120, 100);
    await page.mouse.down();
    await page.mouse.move(300, 160, { steps: 8 });
    await page.mouse.up();
    await until(page, 'Wet', '.lab-status');
    await until(page, 'Saved', '.lab-status');

    // Closed with wet paint, soon after the stroke.
    await page.goto('about:blank');
    await page.goto(lab);
    await until(page, 'Your painting is back.');
    await until(page, 'Wet', '.lab-status');
    expect(await page.getByRole('button', { name: 'Coral' }).getAttribute('aria-pressed')).toBe('true');
    await page.getByRole('button', { name: 'Dry it' }).click();
    await until(page, 'Dry. Saved', '.lab-status');
    const dry = await stillPicture(page);
    expect(dry === blank).toBe(false);

    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Crash test' }).click();
    await until(page, 'Bringing your painting back.');
    await until(page, 'Your painting is back.');
    expect((await stillPicture(page)) === dry).toBe(true);

    // A new sheet is a choice, so then the old painting does not come back.
    await page.getByRole('button', { name: 'Rough' }).click();
    await until(page, 'Dry. Saved', '.lab-status');
    await page.waitForTimeout(300);
    await page.goto('about:blank');
    await page.goto(lab);
    await until(page, 'Dry. Saved', '.lab-status');
    expect(await said(page)).toContain('Lean the Pencil');
    await page.getByRole('button', { name: 'More' }).click();
    expect(await page.getByRole('button', { name: 'Rough' }).getAttribute('aria-pressed')).toBe('true');
    expect(errors).toEqual([]);
    await page.close();
  });

  it('goes back and forward with Undo and Redo, also right before it is closed', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    await page.setViewportSize({ width: 470, height: 678 });
    const lab = new URL('lab/index.html', page.url()).href;
    await page.goto(lab);
    await until(page, 'Dry. Saved', '.lab-status');
    const undo = page.getByRole('button', { name: 'Undo' });
    const redo = page.getByRole('button', { name: 'Redo' });
    expect([await undo.isEnabled(), await redo.isEnabled()]).toEqual([false, false]);
    const stroke = async (y: number) => {
      await page.mouse.move(100, y);
      await page.mouse.down();
      await page.mouse.move(300, y + 20, { steps: 6 });
      await page.mouse.up();
    };
    await stroke(80);
    await page.getByRole('button', { name: 'Dry it' }).click();
    await until(page, 'Dry. Saved', '.lab-status');
    const one = await stillPicture(page);
    await stroke(200);
    await until(page, 'Wet', '.lab-status');
    await undo.click();
    await until(page, 'Dry', '.lab-status');
    expect((await stillPicture(page)) === one).toBe(true);
    await page.getByRole('button', { name: 'Hide' }).click();
    await redo.click();
    await page.waitForFunction(
      () => [...document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Redo')!.disabled,
    );
    // Drawn in one of the next frames, which takes a while on a slow computer.
    await page.waitForFunction((old) => document.querySelector('canvas')!.toDataURL() !== old, one);
    // The second stroke is in the stored copy by now. Undone and closed at once.
    await page.getByRole('button', { name: 'Tools' }).click();
    await until(page, 'Saved', '.lab-status');
    await page.waitForTimeout(3000);
    await undo.click();
    await page.waitForTimeout(700);
    await page.goto('about:blank');
    await page.goto(lab);
    await until(page, 'Your painting is back.');
    await until(page, 'Dry. Saved', '.lab-status');
    await page.getByRole('button', { name: 'Hide' }).click();
    const hidden = await stillPicture(page);
    expect(hidden === one).toBe(true);
    await page.close();
  });

  it('zooms and moves with two fingers, and paints where the Pencil is', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    await page.setViewportSize({ width: 470, height: 678 });
    await page.evaluate(() => localStorage.setItem('field-book.pencil', 'yes'));
    await page.goto(new URL('lab/index.html', page.url()).href);
    await until(page, 'Dry. Saved', '.lab-status');
    await page.getByRole('button', { name: 'Hide' }).click();
    const usual = page.getByRole('button', { name: 'usual view' });
    const size = () => usual.innerText();
    /** The spot on the screen that is darkest, or null when all is bare. */
    const mark = () =>
      page.evaluate(() => {
        const from = document.querySelector('canvas')!;
        const small = document.createElement('canvas');
        [small.width, small.height] = [from.clientWidth, from.clientHeight];
        const context = small.getContext('2d')!;
        context.drawImage(from, 0, 0, small.width, small.height);
        const { data } = context.getImageData(0, 0, small.width, small.height);
        let [x, y, count] = [0, 0, 0];
        for (let i = 0; i < data.length; i += 4) {
          if (data[i]! + data[i + 1]! + data[i + 2]! > 560) continue;
          x += (i / 4) % small.width;
          y += Math.floor(i / 4 / small.width);
          count += 1;
        }
        return count === 0 ? null : { x: x / count, y: y / count, count };
      });
    const near = (spot: { x: number; y: number } | null, x: number, y: number, most = 5) =>
      expect(Math.hypot((spot?.x ?? -99) - x, (spot?.y ?? -99) - y), JSON.stringify(spot)).toBeLessThan(most);
    /** Two fingers go from one place to another, in eight moves. */
    const touch = await page.context().newCDPSession(page);
    const fingers = async (from: number[][], to: number[][]) => {
      const at = (t: number) =>
        from.map(([x, y], id) => ({ id, x: x! + (to[id]![0]! - x!) * t, y: y! + (to[id]![1]! - y!) * t }));
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
      for (let i = 1; i <= 8; i += 1) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 8) });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const dot = async (x: number, y: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 1, y);
      await page.mouse.up();
      await page.waitForTimeout(400);
    };
    await dot(150, 200);
    near(await mark(), 150, 200);
    expect([await size(), await usual.isEnabled()]).toEqual(['100%', false]);
    // Twice as large around the mark, which stays under the fingers.
    await fingers([[110, 200], [190, 200]], [[70, 260], [230, 260]]);
    await page.waitForFunction(() => document.body.textContent!.includes('%') && !document.body.textContent!.includes('100%'));
    const large = Number.parseInt(await size());
    expect(large).toBeGreaterThan(180);
    expect(large).toBeLessThan(230);
    await page.waitForTimeout(300);
    near(await mark(), 150, 260, 10); // the page follows only once the fingers have really moved
    // New paint lands under the Pencil, and no finger paints.
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForTimeout(500);
    expect(await mark()).toBeNull();
    await dot(300, 400);
    near(await mark(), 300, 400);

    // One finger does nothing.
    await fingers([[100, 100]], [[200, 120]]);
    await page.waitForTimeout(400);
    near(await mark(), 300, 400);

    // As far out as it goes, there is still only paper.
    await usual.click();
    await fingers([[60, 200], [400, 200]], [[225, 200], [245, 200]]);
    await page.waitForFunction(() => document.body.textContent!.includes('73%'));
    await page.waitForTimeout(300);
    const corners = await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      const small = document.createElement('canvas');
      [small.width, small.height] = [canvas.width, canvas.height];
      const context = small.getContext('2d')!;
      context.drawImage(canvas, 0, 0);
      return [[1, 1], [canvas.width - 2, 1], [1, canvas.height - 2], [canvas.width - 2, canvas.height - 2]].map(
        ([x, y]) => [...context.getImageData(x!, y!, 1, 1).data.slice(0, 3)],
      );
    });
    // Paper is warm, what lies around it is cool.
    for (const [red, , blue] of corners) expect(red!, JSON.stringify(corners)).toBeGreaterThan(blue!);
    await usual.click();
    expect([await size(), await usual.isEnabled()]).toEqual(['100%', false]);
    await page.close();
  });

  it('tells a finger that paints from two that move the page, and from the hand with the Pencil', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    await page.setViewportSize({ width: 470, height: 678 });
    await page.goto(new URL('lab/index.html', page.url()).href);
    await until(page, 'Dry. Saved', '.lab-status');
    await page.getByRole('button', { name: 'Hide' }).click();
    const undo = page.getByRole('button', { name: 'Undo' });
    const usual = page.getByRole('button', { name: 'usual view' });
    const session = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ id, x, y })) });

    // The second finger lands a moment later. No paint comes of that.
    await touch('touchStart', [100, 200]);
    await touch('touchStart', [100, 200], [200, 200]);
    for (let i = 1; i <= 5; i += 1) await touch('touchMove', [100, 200 + i * 10], [200, 200 + i * 10]);
    await touch('touchEnd');
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].at(-1)!.disabled);
    await page.waitForTimeout(700);
    expect(await undo.isEnabled()).toBe(false);
    await usual.click();

    // One finger paints, until a Pencil was seen.
    await touch('touchStart', [100, 200]);
    for (let i = 1; i <= 5; i += 1) await touch('touchMove', [100 + i * 20, 200]);
    await touch('touchEnd');
    await page.waitForTimeout(700);
    expect(await undo.isEnabled()).toBe(true);
    await undo.click();
    await page.waitForTimeout(700);
    expect(await undo.isEnabled()).toBe(false);

    // The hand shifts the page a little just before the Pencil lands: it goes back, and the Pencil paints.
    await touch('touchStart', [300, 400], [340, 460]);
    for (let i = 1; i <= 5; i += 1) await touch('touchMove', [300 - i * 5, 400], [340 - i * 5, 460]);
    const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number) =>
      session.send('Input.dispatchMouseEvent', { type, x, y: 200, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen' });
    await pen('mousePressed', 150);
    await pen('mouseMoved', 200);
    await touch('touchMove', [200, 400], [240, 460]);
    await pen('mouseReleased', 200);
    await touch('touchEnd');
    await page.waitForTimeout(700);
    expect([await usual.isEnabled(), await undo.isEnabled()]).toEqual([false, true]);
    await page.close();
  });

  it('never paints a speed test on the painting, not even when the graphics are refused', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    await page.setViewportSize({ width: 470, height: 678 });
    await page.goto(new URL('lab/index.html', page.url()).href);
    await until(page, 'Dry. Saved', '.lab-status');
    await page.waitForTimeout(300);
    const before = await stillPicture(page);
    await page.getByRole('button', { name: 'More' }).click();
    await page.evaluate(() => {
      const proto = HTMLCanvasElement.prototype;
      const { getContext } = proto;
      proto.getContext = () => null;
      Object.assign(window, { lendAgain: () => (proto.getContext = getContext) });
    });
    await page.getByRole('button', { name: 'Speed test' }).click();
    const again = page.getByRole('button', { name: 'Bring my painting back' });
    await again.waitFor({ timeout: 60_000 });
    await page.evaluate('lendAgain()');
    await again.click();
    await until(page, 'Dry. Saved', '.lab-status');
    await page.waitForTimeout(1000);
    await until(page, 'Dry. Saved', '.lab-status');
    expect((await stillPicture(page)) === before).toBe(true);
    await page.close();
  });

  it('offers new paper when the stored painting cannot be opened, and only after two taps', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    await page.setViewportSize({ width: 470, height: 678 });
    const lab = new URL('lab/index.html', page.url()).href;
    await page.goto(lab);
    await until(page, 'Dry. Saved', '.lab-status');
    await page.goto(new URL('.', page.url()).href.replace(/lab\/$/, ''));
    const damage = () =>
      page.evaluate(
        () =>
          new Promise<string>((resolve) => {
            const opening = indexedDB.open('field-book');
            opening.onsuccess = () => {
              const store = opening.result.transaction('files', 'readwrite').objectStore('files');
              const reading = store.get('painting/latest');
              reading.onsuccess = () => {
                const copies = [{ number: 1, state: { format: 99 }, pieces: [] }];
                store.put({ ...reading.result, copies }, 'painting/latest').onsuccess = () => {
                  opening.result.close();
                  resolve(reading.result.id);
                };
              };
            };
          }),
      );
    await damage();
    await page.goto(lab);
    await until(page, 'newer version', '[role=alert]');
    await page.getByRole('button', { name: 'Start on new paper' }).click();
    expect(await page.locator('[role=alert]').innerText()).toContain('newer version');
    await page.getByRole('button', { name: 'Yes, replace my painting' }).click();
    await until(page, 'Dry. Saved', '.lab-status');
    expect(await page.locator('[role=alert]').count()).toBe(0);
    await page.close();
  });

  it('asks before trying again when the graphics keep getting lost', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    await page.setViewportSize({ width: 470, height: 678 });
    await page.goto(new URL('lab/index.html', page.url()).href);
    await until(page, 'Dry. Saved', '.lab-status');
    const lose = () =>
      page.evaluate(() =>
        document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
      );
    for (let i = 0; i < 2; i += 1) {
      const before = await page.evaluateHandle(() => document.querySelector('canvas'));
      await lose();
      await page.waitForFunction((old) => document.querySelector('canvas') !== old, before);
      await page.waitForTimeout(1500);
    }
    await lose();
    await page.getByRole('button', { name: 'Bring my painting back' }).click();
    await page.waitForFunction(() => !document.querySelector('[role=alert]'));
    await page.close();
  });
});
