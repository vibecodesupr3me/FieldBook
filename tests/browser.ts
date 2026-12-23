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
