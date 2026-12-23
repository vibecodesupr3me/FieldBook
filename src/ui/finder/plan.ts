// The crash finder makes the first stroke on a new sheet again and again, and
// remembers the count across crashes.
import type { Trial } from '../../engine';

export interface Version {
  name: string;
  trial?: Trial;
  tries: number;
}

/** Milliseconds between a new sheet and its first stroke: those that crashed most. */
export const pauses = [200, 400] as const;

// The old engine lost 9 of 19 this way, so 20 good ones are not luck.
export const plan: readonly Version[] = [
  { name: 'New engine', tries: 40 },
  { name: 'Reading paint back', trial: 'readBack', tries: 20 },
  { name: 'Adding up on the chip', trial: 'addUp', tries: 20 },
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
  const next = at + (done ? 1 : 0);
  return { running: next < plan.length, at: next, results };
}

/** `found` says whether results from before were there when the page opened. */
export function report(progress: Progress, device: string, found: boolean): string {
  return [
    'FIELD BOOK CRASH FINDER 6',
    `Device: ${device}`,
    `Earlier results when opened: ${found ? 'found' : 'none'}`,
    ...plan.map(({ name, tries }, i) => {
      const { good, crash } = progress.results[i]!;
      if (crash !== null) return `${name}: CRASHED on try ${good + 1} (${crash})`;
      if (good >= tries) return `${name}: ${good} of ${tries} fine`;
      if (good > 0) return `${name}: ${good} of ${tries} fine so far`;
      return `${name}: not tried`;
    }),
  ].join('\n');
}
