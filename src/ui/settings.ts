// How the paint behaves, for the painting screen and the lab.
import type { Tool, WatercolorEngine } from '../engine';

/** Raise this with every change that goes to the phone, so reports can be told apart. */
export const version = 'Version 30';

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

/** What the owner approved. The sliders in the lab start here, and the app always uses these. */
export const startSettings: Readonly<Settings> = {
  size: 60,
  water: 70,
  load: 55,
  drying: 60,
  edge: 50,
  grain: 34,
  relief: 50,
  wetShows: 100,
  tiltWidth: 100,
  drySpeed: 1100,
};

export function applySettings(engine: WatercolorEngine, settings: Settings) {
  engine.setDryingSpeed(60 / settings.drying);
  engine.setTuning({
    edge: settings.edge / 100,
    grain: settings.grain / 100,
    relief: settings.relief / 100,
    wetShows: settings.wetShows / 100,
    tiltWidth: settings.tiltWidth / 100,
    drySpeed: settings.drySpeed,
  });
}

export const usesPaint = (tool: Tool) => tool === 'brush' || tool === 'spatter';

/** The brush as it is dipped before each stroke. */
export const loadedBrush = (tool: Tool, paintId: string, { size, water, load }: Settings) => ({
  tool,
  size,
  mix: usesPaint(tool) ? [{ paintId, amount: 1 }] : [],
  water: water / 100,
  load: load / 100,
});
