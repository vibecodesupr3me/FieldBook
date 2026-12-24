// Makes the pictures in this folder from mock.html, and checks the rules a computer can check.
// Use: node design/phase-2/render.mjs [folder] [part of a name] [--guides]
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const words = process.argv.slice(2).filter((word) => !word.startsWith('--'));
const [folder = import.meta.dirname, part = ''] = words;
const guides = process.argv.includes('--guides');
const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium',
  args: ['--allow-file-access-from-files'],
});
const page = await browser.newPage({ deviceScaleFactor: guides ? 1 : 2 });
await page.goto(pathToFileURL(join(import.meta.dirname, 'mock.html')).href);
const shots = await page.evaluate(() => Object.entries(window.shots).map(([name, [, size]]) => [name, size]));
let wrong = 0;
for (const [name, [width, height]] of shots.filter(([name]) => name.includes(part))) {
  await page.setViewportSize({ width, height });
  await page.evaluate(([shot, lines]) => window.draw(shot, lines), [name, guides]);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
  });
  // Buttons and text: at least 44 x 44, off the fold, off the strip and the bottom bar, not on each other.
  const faults = await page.evaluate(() => {
    const screen = document.querySelector('.screen').getBoundingClientRect();
    const upright = !!document.querySelector('.upright');
    const closed = screen.width === 466;
    const edge = { right: screen.width - (upright ? 0 : 84), bottom: screen.height - 34 };
    // A list may run on below the screen.
    const list = (item) => item.closest('[style*="align-content:start"]');
    const found = [];
    const buttons = [...document.querySelectorAll('.screen button')].map((item) => ({ item, box: item.getBoundingClientRect(), text: item.textContent.trim() || item.className }));
    const words = [...document.querySelectorAll('.screen span, .screen b, .screen div')]
      .filter((item) => !item.closest('.ios') && [...item.childNodes].some((node) => node.nodeType === 3 && node.data.trim()))
      .map((item) => {
        const range = document.createRange();
        range.selectNodeContents(item);
        if (range.getBoundingClientRect().width > item.getBoundingClientRect().width + 1 && getComputedStyle(item).overflow !== 'hidden') found.push(`text too wide: ${item.textContent}`);
        return { item, box: item.getBoundingClientRect(), text: item.textContent };
      });
    for (const { box, text } of buttons) if (box.width < 43.9 || box.height < 43.9) found.push(`small: ${text} ${box.width.toFixed()} x ${box.height.toFixed()}`);
    for (const { item, box, text } of [...buttons, ...words]) {
      if (box.right > edge.right + 0.5) found.push(`in the strip: ${text}`);
      if (box.bottom > edge.bottom + 8.5 && !list(item)) found.push(`too low: ${text}`);
      if (box.left < 0 || box.top < 0) found.push(`outside: ${text}`);
      if (closed) continue;
      const [from, to, fold] = upright ? [box.top, box.bottom, 393] : [box.left, box.right, 475.5];
      if (from < fold + 4 && to > fold - 4) found.push(`on the fold: ${text}`);
    }
    buttons.forEach((a, i) => buttons.slice(i + 1).forEach((b) => {
      if (a.item.closest('.card') !== b.item.closest('.card') || list(a.item) !== list(b.item)) return;
      if (a.box.left < b.box.right - 0.5 && b.box.left < a.box.right - 0.5 && a.box.top < b.box.bottom - 0.5 && b.box.top < a.box.bottom - 0.5) found.push(`on each other: ${a.text} and ${b.text}`);
    }));
    return found;
  });
  wrong += faults.length;
  console.log(name, faults.length ? faults : 'fine');
  await page.screenshot({ path: join(folder, `${name}.jpg`), type: 'jpeg', quality: 88 });
}
await browser.close();
process.exitCode = wrong ? 1 : 0;
