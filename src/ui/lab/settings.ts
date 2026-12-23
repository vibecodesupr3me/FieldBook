import type { PaperKind } from '../../engine';
import type { ScreenInfo } from '../../platform';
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

const frames = (summary: FrameSummary | null) =>
  summary
    ? `${summary.perSecond} frames/s, slowest frame ${summary.slowest} ms, ${summary.frames} frames`
    : 'not measured';

/** Raise this with every change that goes to the phone, so reports can be told apart. */
export const labVersion = 'Round 3, version 21';

export function buildLabReport(
  device: string,
  screen: ScreenInfo,
  settings: Settings,
  paper: PaperKind,
  painting: FrameSummary | null,
  speed: SpeedResult | null,
  reading: FrameSummary | null,
  copying: string[],
  log: string[],
): string {
  return [
    'FIELD BOOK PAINT LAB',
    labVersion,
    `Device: ${device}`,
    `Usable size: ${screen.viewport.width} x ${screen.viewport.height}, pixel ratio ${screen.pixelRatio}`,
    `While painting: ${frames(painting)}`,
    `Whole page wet: ${frames(speed?.wholePageWet ?? null)}`,
    `While copying: ${frames(reading)}`,
    ...copying.map((line) => `Copies: ${line}`),
    `Paper: ${paper}`,
    ...sliders.map(({ key, label, show }) => `${label}: ${show(settings[key])}`),
    'Log:',
    ...log,
  ].join('\n');
}
