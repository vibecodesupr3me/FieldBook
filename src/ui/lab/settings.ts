import { paints, type PaperKind, type Tool } from '../../engine';
import type { Platform, ScreenInfo } from '../../platform';
import { page } from './drawingSize';
import type { FrameSummary } from './frameMeter';
import type { SpeedResult } from './speedTest';

export interface Settings {
  size: number;
  water: number;
  load: number;
  drying: number;
  edge: number;
  grain: number;
  relief: number;
  wetShows: number;
  tiltWidth: number;
  drySpeed: number;
}

export const tools: readonly [Tool, string][] = [
  ['brush', 'Brush'],
  ['water', 'Water'],
  ['lift', 'Lift'],
  ['spatter', 'Spatter'],
];

export interface Slider {
  key: keyof Settings;
  label: string;
  min: number;
  max: number;
  start: number;
  show(value: number): string;
}

const percent = (value: number) => `${Math.round(value)}%`;

export const sliders: readonly Slider[] = [
  { key: 'size', label: 'Brush size', min: 10, max: 140, start: 60, show: String },
  { key: 'water', label: 'Water', min: 0, max: 100, start: 70, show: percent },
  { key: 'load', label: 'Paint', min: 5, max: 100, start: 55, show: percent },
  { key: 'drying', label: 'A wash dries in', min: 10, max: 180, start: 60, show: (v) => `${v} s` },
  { key: 'edge', label: 'Dark edges', min: 0, max: 100, start: 50, show: percent },
  { key: 'relief', label: 'Paper texture', min: 0, max: 250, start: 50, show: percent },
  { key: 'grain', label: 'Paper shows in the paint', min: 0, max: 250, start: 34, show: percent },
  { key: 'wetShows', label: 'Wet paper shows', min: 0, max: 250, start: 100, show: percent },
  { key: 'tiltWidth', label: 'Tilt widens the brush', min: 0, max: 100, start: 100, show: percent },
  { key: 'drySpeed', label: 'Goes dry above this speed', min: 300, max: 3000, start: 1100, show: String },
];

export const startSettings = Object.fromEntries(
  sliders.map(({ key, start }) => [key, start]),
) as unknown as Settings;

/** What lies on the desk: comes back with the painting. */
export interface Desk {
  settings: Settings;
  paintId: string;
  tool: Tool;
}

const deskKey = 'field-book.lab-desk';

/** Anything that is missing or makes no sense gets its usual value. */
export function readDesk(storage: Platform['storage']): Desk {
  let kept: Partial<Desk> = {};
  try {
    kept = (JSON.parse(storage.read(deskKey) ?? '{}') as Partial<Desk> | null) ?? {};
  } catch {
    // Damaged, so the usual values.
  }
  const settings = { ...startSettings };
  for (const { key, min, max } of sliders) {
    const value = kept.settings?.[key];
    if (typeof value === 'number' && value >= min && value <= max) settings[key] = value;
  }
  return {
    settings,
    paintId: paints.find(({ id }) => id === kept.paintId)?.id ?? 'teal',
    tool: tools.find(([kind]) => kind === kept.tool)?.[0] ?? 'brush',
  };
}

export const writeDesk = (storage: Platform['storage'], desk: Desk) =>
  storage.write(deskKey, JSON.stringify(desk));

const frames = (summary: FrameSummary | null) =>
  summary
    ? `${summary.perSecond} frames/s, slowest frame ${summary.slowest} ms, ${summary.frames} frames`
    : 'not measured';

/** Raise this with every change that goes to the phone, so reports can be told apart. */
export const labVersion = 'Round 3, version 27';

export function buildLabReport(
  device: string,
  screen: ScreenInfo,
  settings: Settings,
  paper: PaperKind,
  painting: FrameSummary | null,
  speed: SpeedResult | null,
  moving: FrameSummary | null,
  reading: FrameSummary | null,
  copying: string[],
  undoing: string,
  view: string,
  log: string[],
): string {
  return [
    'FIELD BOOK PAINT LAB',
    labVersion,
    `Device: ${device}`,
    `Usable size: ${screen.viewport.width} x ${screen.viewport.height}, pixel ratio ${screen.pixelRatio}`,
    `While painting: ${frames(painting)}`,
    `Whole page wet: ${frames(speed?.wholePageWet ?? null)}`,
    `While two fingers move the page: ${frames(moving)}`,
    `While copying: ${frames(reading)}`,
    ...copying.map((line) => `Saving: ${line}`),
    `Undo: ${undoing}`,
    `Sheet: ${page.width} x ${page.height}, shown at ${view}`,
    `Paper: ${paper}`,
    ...sliders.map(({ key, label, show }) => `${label}: ${show(settings[key])}`),
    'Log:',
    ...log,
  ].join('\n');
}
