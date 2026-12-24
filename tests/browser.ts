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
