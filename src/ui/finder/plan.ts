// The crash finder makes the first stroke on a new sheet again and again, and
// remembers the count across crashes.
import type { Trial } from '../../engine';

type Results = Progress['results'];

export interface Version {
  name: string;
  trial?: Trial;
  /** A quarter of the sheet, so about a quarter of the memory. */
  small?: true;
  tries: number;
  /** Some parts only say something after a certain result. */
  needs?: (results: Results) => boolean;
}

/** Milliseconds between a new sheet and its first stroke: those that crashed most. */
export const pauses = [200, 400] as const;

const crashed = (part: number) => (results: Results) => results[part]!.crash !== null;
const held = (part: number) => (results: Results) => results[part]!.crash === null;

// Without rest the old engine lost 8 of 18, so 20 good ones are not luck.
export const plan: readonly Version[] = [
  { name: 'New measuring', tries: 40 },
  { name: 'Old measuring', trial: 'oldMeasuring', tries: 20, needs: held(0) },
  { name: 'Without measuring', trial: 'noMeasuring', tries: 20, needs: crashed(0) },
  { name: 'Water without brush', trial: 'noBrush', tries: 20, needs: crashed(2) },
  { name: 'Brush without water', trial: 'noWater', tries: 20, needs: crashed(2) },
  { name: 'Small sheet', small: true, tries: 20, needs: crashed(2) },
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
  if (!done) return { running: true, at, results };
  const next = plan.findIndex(({ needs }, i) => i > at && (!needs || needs(results)));
  return { running: next >= 0, at: next < 0 ? plan.length : next, results };
}

/** `found` says whether results from before were there when the page opened. */
export function report(progress: Progress, device: string, found: boolean): string {
  return [
    'FIELD BOOK CRASH FINDER 5',
    `Device: ${device}`,
    `Earlier results when opened: ${found ? 'found' : 'none'}`,
    ...plan.map(({ name, tries }, i) => {
      const { good, crash } = progress.results[i]!;
      if (crash !== null) return `${name}: CRASHED on try ${good + 1} (${crash})`;
      if (good >= tries) return `${name}: ${good} of ${tries} fine`;
      if (good > 0) return `${name}: ${good} of ${tries} fine so far`;
      return `${name}: ${progress.at > i ? 'not needed' : 'not tried'}`;
    }),
  ].join('\n');
}
