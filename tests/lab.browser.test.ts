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
