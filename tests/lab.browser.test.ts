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
    type Event = [type: 'down' | 'move' | 'up', pointer: 'touch' | 'pen', id: number, x: number, y: number];
    /** All at once, because how soon one follows the other matters, and computers differ in speed. */
    const send = (events: Event[]) =>
      page.evaluate((events) => {
        const canvas = document.querySelector('canvas')!;
        canvas.setPointerCapture = () => {}; // refuses pointers that are not real
        for (const [type, pointerType, pointerId, clientX, clientY] of events) {
          canvas.dispatchEvent(new PointerEvent(`pointer${type}`, { pointerType, pointerId, clientX, clientY, bubbles: true }));
        }
      }, events);
    const fiveMoves = (to: (i: number) => Event[]) => [1, 2, 3, 4, 5].flatMap(to);

    // The second finger lands a moment later. No paint comes of that.
    await send([
      ['down', 'touch', 11, 100, 200],
      ['down', 'touch', 12, 200, 200],
      ...fiveMoves((i) => [['move', 'touch', 11, 100, 200 + i * 10], ['move', 'touch', 12, 200, 200 + i * 10]]),
      ['up', 'touch', 11, 100, 250],
      ['up', 'touch', 12, 200, 250],
    ]);
    await page.waitForTimeout(700);
    expect([await usual.isEnabled(), await undo.isEnabled()]).toEqual([true, false]);
    await usual.click();

    // One finger paints, until a Pencil was seen.
    await send([
      ['down', 'touch', 13, 100, 200],
      ...fiveMoves((i) => [['move', 'touch', 13, 100 + i * 20, 200]]),
      ['up', 'touch', 13, 200, 200],
    ]);
    await page.waitForTimeout(700);
    expect([await usual.isEnabled(), await undo.isEnabled()]).toEqual([false, true]);
    await undo.click();
    await page.waitForTimeout(700);
    expect(await undo.isEnabled()).toBe(false);

    // The same touches move the page without the Pencil, and not when it lands right after them:
    // then they were the hand that holds it.
    await send([
      ['down', 'touch', 14, 300, 400],
      ['down', 'touch', 15, 340, 460],
      ...fiveMoves((i) => [['move', 'touch', 14, 300, 400 - i * 5], ['move', 'touch', 15, 340, 460 - i * 5]]),
    ]);
    await send([
      ['up', 'touch', 14, 300, 375],
      ['up', 'touch', 15, 340, 435],
    ]);
    await page.waitForTimeout(700);
    expect(await usual.isEnabled()).toBe(true);
    await usual.click();
    await send([
      ['down', 'touch', 16, 300, 400],
      ['down', 'touch', 17, 340, 460],
      ...fiveMoves((i) => [['move', 'touch', 16, 300, 400 - i * 5], ['move', 'touch', 17, 340, 460 - i * 5]]),
      ['down', 'pen', 18, 150, 200],
      ['move', 'pen', 18, 200, 200],
      ['move', 'touch', 16, 300, 300],
      ['up', 'pen', 18, 200, 200],
      ['up', 'touch', 16, 300, 300],
      ['up', 'touch', 17, 340, 435],
    ]);
    await page.waitForTimeout(700);
    expect([await usual.isEnabled(), await undo.isEnabled()]).toEqual([false, true]);
    await page.close();
  });

  it('makes a picture to share, keeps one of each pause, and paints the recording again', async () => {
    const page = await browser.open('engineModule', 'engine/index.ts');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.setViewportSize({ width: 470, height: 678 });
    await page.addInitScript(() => {
      const shared: File[] = [];
      Object.assign(window, { shared, refuses: '' });
      navigator.canShare = () => true;
      navigator.share = async ({ files } = {}) => {
        const { refuses } = window as unknown as { refuses: string };
        if (refuses) throw new DOMException('no', refuses);
        shared.push(...files!);
      };
    });
    await page.goto(new URL('lab/index.html', page.url()).href);
    await until(page, 'Dry. Saved', '.lab-status');
    await page.mouse.move(120, 100);
    await page.mouse.down();
    await page.mouse.move(300, 160, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Dry it' }).click();
    const dry = await stillPicture(page);

    // After a while without a stroke, a small picture for the replay is stored.
    const pictures = () =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('field-book');
            open.onsuccess = () => {
              const names = open.result.transaction('files').objectStore('files').getAllKeys();
              names.onsuccess = () => {
                open.result.close();
                resolve(names.result.filter((name) => String(name).includes('/replay/pictures/')).length);
              };
            };
          }),
      );
    expect(await pictures()).toBe(0);
    for (const start = Date.now(); (await pictures()) === 0 && Date.now() - start < 30_000; ) await page.waitForTimeout(500);
    expect(await pictures()).toBe(1);

    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'What I see' }).click();
    const card = page.getByRole('dialog');
    await card.waitFor({ timeout: 60_000 });
    expect(await card.innerText()).toContain('1410 x 2034');
    const share = card.getByRole('button', { name: 'Share or save' });
    await share.click();
    const shared = await page.evaluate(() =>
      (window as unknown as { shared: File[] }).shared.map(({ name, type, size }) => ({ name, type, size })),
    );
    expect(shared).toMatchObject([{ name: expect.stringMatching(/^Field Book \d{4}-\d\d-\d\d\.jpg$/), type: 'image/jpeg' }]);
    expect(shared[0]!.size).toBeGreaterThan(20_000);
    const refuse = (name: string) => page.evaluate((refuses) => void Object.assign(window, { refuses }), name);
    await refuse('AbortError'); // closed the sheet without choosing
    await share.click();
    expect(await card.getByRole('alert').count()).toBe(0);
    await refuse('NotAllowedError');
    await share.click();
    await card.getByRole('alert').waitFor();
    await card.getByRole('button', { name: 'Close' }).click();

    // Stopped halfway, and then to the end. The painting is back each time.
    await page.getByRole('button', { name: 'Check recording' }).click();
    await page.getByRole('button', { name: 'Stop' }).click();
    await until(page, 'The check was stopped.', '.lab-panel > [role=status]');
    expect(await stillPicture(page)).toBe(dry);
    await page.getByRole('button', { name: 'Check recording' }).click();
    await until(page, 'The recording paints exactly the same picture.', '.lab-panel > [role=status]');
    expect(await stillPicture(page)).toBe(dry);
    expect(errors).toEqual([]);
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
