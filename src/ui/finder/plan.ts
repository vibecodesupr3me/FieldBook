// The crash finder makes the first stroke on a new sheet again and again, with one
// change to the engine at a time, and remembers the count across crashes.
import type { Trial } from '../../engine';

export interface Version {
  name: string;
  trial?: Trial;
  /** A quarter of the sheet, so about a quarter of the memory. */
  small?: true;
  tries: number;
}

export const plan: readonly Version[] = [
  { name: 'As it is now', tries: 40 },
  { name: 'Warmed up first', trial: 'warm', tries: 25 },
  { name: 'Wetness read directly', trial: 'direct', tries: 25 },
  { name: 'Four textures at a time', trial: 'halves', tries: 25 },
  { name: 'Waits after each step', trial: 'wait', tries: 25 },
  { name: 'Whole view each time', trial: 'whole', tries: 25 },
  { name: 'Small sheet', small: true, tries: 25 },
];

export interface Progress {
  running: boolean;
  /** Which version is being tried. */
  at: number;
  results: { good: number; crash: string | null }[];
}

export const fresh = (): Progress => ({
  running: false,
  at: 0,
  results: plan.map(() => ({ good: 0, crash: null })),
});

/** Runs one part anew, then goes on to the next. Other results stay. */
export function startAt(progress: Progress, at: number): Progress {
  const results = progress.results.map((result, i) => (i === at ? { good: 0, crash: null } : result));
  return { running: true, at, results };
}

export function parse(text: string | null): Progress {
  try {
    const value = JSON.parse(text ?? '') as Progress;
    if (value.results.length === plan.length && value.at >= 0 && value.at <= plan.length) return value;
  } catch {
    // Damaged or from an older version: start over.
  }
  return fresh();
}

/** One first stroke is over. `crash` says what the phone was doing, or null when all went well. */
export function record(progress: Progress, crash: string | null): Progress {
  const { at } = progress;
  const results = progress.results.map((result, i) => {
    if (i !== at) return result;
    return crash === null ? { ...result, good: result.good + 1 } : { ...result, crash };
  });
  const done = crash !== null || results[at]!.good >= plan[at]!.tries;
  // If the engine as it is never crashes here, trying changes to it shows nothing.
  const pointless = at === 0 && done && crash === null;
  const next = pointless ? plan.length : at + (done ? 1 : 0);
  return { running: next < plan.length, at: next, results };
}

/** `found` says whether results from before were there when the page opened. */
export function report(progress: Progress, device: string, found: boolean): string {
  return [
    'FIELD BOOK CRASH FINDER 2',
    `Device: ${device}`,
    `Earlier results when opened: ${found ? 'found' : 'none'}`,
    ...plan.map(({ name, tries }, i) => {
      const { good, crash } = progress.results[i]!;
      if (crash !== null) return `${name}: CRASHED on try ${good + 1} (${crash})`;
      if (good >= tries) return `${name}: ${good} of ${tries} fine`;
      return `${name}: ${good > 0 ? `${good} of ${tries} fine so far` : 'not tried'}`;
    }),
  ].join('\n');
}
