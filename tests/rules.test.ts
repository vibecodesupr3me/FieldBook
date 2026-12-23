// The project rules that a computer can check. See CLAUDE.md.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(import.meta.dirname, '../src');

const read = (folder: string) =>
  readdirSync(join(src, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => {
      const path = join(src, folder, name);
      return { path: relative(src, path), text: readFileSync(path, 'utf8') };
    });

const breaking = (folder: string, pattern: RegExp) =>
  read(folder)
    .filter(({ text }) => pattern.test(text))
    .map(({ path }) => path);

const importsUi = /(?:from|import)\s*\(?\s*['"][^'"]*\/ui(?:\/|['"])/;

describe('project rules', () => {
  it('finds the code it is meant to check', () => {
    expect(read('.').length).toBeGreaterThan(5);
    expect(importsUi.test(`import { a } from '../ui/check/report'`)).toBe(true);
    expect(importsUi.test(`await import('../ui')`)).toBe(true);
  });

  it('the engine never imports from the interface', () => {
    expect(breaking('engine', importsUi)).toEqual([]);
  });

  it('the platform layer never imports from the interface', () => {
    expect(breaking('platform', importsUi)).toEqual([]);
  });

  it('no flat values between shaders, which make Safari lose the graphics', () => {
    expect(breaking('engine', /\bflat\s+(?:in|out)\b/)).toEqual([]);
    expect(/\bflat\s+(?:in|out)\b/.test('flat out vec3 a;')).toBe(true);
  });

  it('nothing reads Pencil pressure', () => {
    expect(breaking('.', /\bpressure\b/i)).toEqual([]);
  });
});
