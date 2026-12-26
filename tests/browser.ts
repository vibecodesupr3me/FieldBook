// Starts the app's code in a real browser, with graphics done in software.
import { existsSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

const installed = '/opt/pw-browsers/chromium';

export async function startBrowser() {
  const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  const browser = await chromium.launch({
    ...(existsSync(installed) ? { executablePath: installed } : { channel: 'chrome' }),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const { port } = server.httpServer!.address() as { port: number };
  return {
    /** An empty page of the site, with one file of the code as `window[name]`. */
    async open(name: string, file: string): Promise<Page> {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${port}/FieldBook/index.html`);
      // As text, because Vitest rewrites imports it can see.
      await page.evaluate(
        `import('/FieldBook/src/${file}').then((module) => { window.${name} = module; })`,
      );
      return page;
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

export const picture = (page: Page) => page.evaluate(() => document.querySelector('canvas')!.toDataURL());

export const until = (page: Page, text: string, place = '[role=status]') =>
  page.waitForFunction(
    ([where, what]) => document.querySelector(where!)?.textContent?.includes(what!),
    [place, text],
    { timeout: 100_000 },
  );

/** Waits until nothing moves any more, then gives the picture. */
export async function stillPicture(page: Page) {
  let last = '';
  for (const start = Date.now(); Date.now() - start < 100_000; ) {
    const now = await picture(page);
    if (now === last) return now;
    last = now;
    await page.waitForTimeout(700);
  }
  throw new Error('The picture never came to rest.');
}

/** The screens of the Duo, as measured. `short` ones come up after some returns from another app. */
export const closed = { width: 466, height: 678 };
export const closedShort = { width: 466, height: 596 };
export const open = { width: 951, height: 669 };
export const short = { width: 951, height: 587 };
export const upright = { width: 669, height: 869 };
export const screens = [closed, closedShort, open, short, upright];

/** On the screen that is in front: below a card, the one before stays open. */
export const button = (page: Page, name: string | RegExp) =>
  page.locator(':is(main, aside):not([inert])').getByRole('button', { name, exact: true });

/** The buttons work before the paper does. */
export const paperReady = async (page: Page) => {
  await page.waitForFunction(() => (document.querySelector('canvas')?.width ?? 300) !== 300, undefined, { timeout: 60_000 });
  await page.waitForTimeout(700);
};

export const undoable = (page: Page) =>
  page.waitForFunction(() => document.querySelector<HTMLButtonElement>('[aria-label=Undo]')?.disabled === false, undefined, { timeout: 60_000 });

export async function stroke(page: Page, y: number, x = 130) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 170, y + 20, { steps: 6 });
  await page.mouse.up();
}

/** How many units of the canvas, or of a picture, have paint, by its color, and where. */
export const paint = (page: Page, place = 'canvas') =>
  page.evaluate((where) => {
    const from = document.querySelector<HTMLCanvasElement | HTMLImageElement>(where)!;
    const small = document.createElement('canvas');
    [small.width, small.height] = [from.clientWidth, from.clientHeight];
    const context = small.getContext('2d')!;
    context.drawImage(from, 0, 0, small.width, small.height);
    const { data } = context.getImageData(0, 0, small.width, small.height);
    const found = { teal: 0, coral: 0, map: 0, y: 0 };
    let all = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [red, green, blue] = [data[i]!, data[i + 1]!, data[i + 2]!];
      if (blue - red > 130 && green < 130) found.map += 1;
      else if (blue - red > 40) found.teal += 1;
      else if (red - blue > 40) found.coral += 1;
      else continue;
      all += 1;
      found.y += Math.floor(i / 4 / small.width);
    }
    return { ...found, y: all && found.y / all };
  }, place);

export const painted = async (page: Page, color: 'teal' | 'coral' | 'map') => {
  for (const start = Date.now(); Date.now() - start < 60_000; await page.waitForTimeout(300)) {
    const now = await paint(page);
    if (now[color] > 1000) return now;
  }
  throw new Error(`No ${color} on the paper: ${JSON.stringify(await paint(page))}`);
};

/** Gives the page a size of the Duo, with the clock strip and the bar that belong to it. */
export async function setScreen(page: Page, size: typeof closed) {
  const phone = await page.context().newCDPSession(page);
  await page.setViewportSize(size);
  await phone.send('Emulation.setSafeAreaInsetsOverride', { insets: { right: size === upright ? 0 : 84, bottom: 34 } });
  await phone.detach();
  await page.waitForTimeout(300);
}

/**
 * What can be tapped or read on the screen that is in front, and which rules it breaks. What is
 * in a list may run on below other things, because it can be scrolled.
 */
export async function brokenRules(page: Page, size: typeof closed, list = 'no list') {
  const right = size === upright ? 0 : 84;
  const boxes = await page.evaluate(
    (inList) =>
      [...document.querySelectorAll(':is(main, aside):not([inert]) :is(button, a, input, p, h1, h2, b, .month-color)')]
        .filter((each) => each.getClientRects().length > 0)
        .map((each) => {
          const { left, top, right, bottom } = each.getBoundingClientRect();
          const name = each.getAttribute('aria-label') ?? each.textContent!;
          const tapped = /^(BUTTON|A|INPUT)$/.test(each.tagName);
          return { name, tapped, listed: each.closest(inList) !== null, left, top, right, bottom };
        }),
    list,
  );
  const found: string[] = [];
  for (const [i, a] of boxes.entries()) {
    if (a.tapped && (a.right - a.left < 44 || a.bottom - a.top < 44)) found.push(`${a.name} is small`);
    if (a.left < 0 || a.right > size.width - right) found.push(`${a.name} is too far out`);
    if (!a.listed && (a.top < 0 || a.bottom > size.height - 34)) found.push(`${a.name} is too far up or down`);
    // Upright, the strip at the top is not part of the page, so the fold is counted from the bottom.
    const [from, to, fold] = size === upright ? [a.top, a.bottom, size.height - 475.5] : [a.left, a.right, 475.5];
    if (size.width > 560 && from < fold && to > fold) found.push(`${a.name} is on the fold`);
    for (const b of boxes.slice(i + 1)) {
      if (a.listed !== b.listed) continue;
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) found.push(`${a.name} is over ${b.name}`);
    }
  }
  return {
    buttons: boxes.filter(({ tapped }) => tapped).map(({ name }) => name),
    found: found.map((what) => `${size.width} x ${size.height}: ${what}`),
  };
}
