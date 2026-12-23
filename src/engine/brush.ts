// Turns Pencil samples into pieces of brush mark. No graphics code here.
import type { BrushState, PenSample, Tuning } from './types';

/** One spot under the brush. */
export interface Dab {
  x: number;
  y: number;
  radius: number;
  water: number;
  paint: number;
  /** 0 covers everything, 1 only touches the high points of the paper. */
  dry: number;
}

export type Segment = [from: Dab, to: Dab];

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export class BrushStroke {
  private last: Dab | null = null;
  private tilt = 0;
  private distance = 0;

  private nextDrop = 0; // distance at which spatter throws again

  /** The seed decides where spatter lands, so a recorded stroke repeats exactly. */
  constructor(
    private readonly brush: BrushState,
    private readonly tuning: Tuning,
    private seed = 1,
  ) {}

  add(sample: PenSample): Segment[] {
    const { last } = this;
    const moved = last ? Math.hypot(sample.x - last.x, sample.y - last.y) : 0;
    // The Pencil reports over 300 points a second; ones this close add nothing.
    if (last && moved < 0.4) return [];
    this.distance += moved;
    // Tilt jitters a little, so ease towards it over a few units of travel.
    this.tilt = last ? this.tilt + (sample.tilt - this.tilt) * (1 - Math.exp(-moved / 6)) : sample.tilt;
    const dab = this.dab(sample);
    this.last = dab;
    return this.brush.tool === 'spatter' ? this.throwDrops(dab) : [[last ?? dab, dab]];
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    // The lowest bits of this kind of sequence repeat quickly.
    return (this.seed >>> 8) / 2 ** 24;
  }

  /** Many specks and a few fat drops, scattered around the Pencil. */
  private throwDrops(dab: Dab): Segment[] {
    const drops: Segment[] = [];
    while (this.distance >= this.nextDrop) {
      const count = this.nextDrop === 0 ? 6 : 2;
      this.nextDrop += 12;
      for (let i = 0; i < count; i += 1) {
        const angle = this.random() * Math.PI * 2;
        const away = Math.sqrt(this.random()) * this.brush.size;
        const drop = {
          ...dab,
          x: dab.x + Math.cos(angle) * away,
          y: dab.y + Math.sin(angle) * away,
          radius: 0.9 + this.random() ** 4 * this.brush.size * 0.1,
          dry: 0,
        };
        drops.push([drop, drop]);
      }
    }
    return drops;
  }

  private dab({ x, y, speed }: PenSample): Dab {
    const { size, water, load, tool } = this.brush;
    const { tiltWidth, drySpeed } = this.tuning;
    const lean = Math.min(1, Math.max(0, this.tilt)) ** 1.2;
    const width = size * (0.12 + 0.88 * (tiltWidth * lean + (1 - tiltWidth) * 0.45));
    // A wider mark empties the brush sooner.
    const left = Math.exp(-this.distance / (2600 / (0.5 + width / 60)));
    const wetness = water * left;
    const dry = Math.max(smooth(drySpeed, drySpeed * 2.6, speed), 1 - smooth(0.02, 0.2, wetness));
    // Here water means how hard it soaks up. It works the same at any speed.
    if (tool === 'lift') return { x, y, radius: Math.max(1.1, width / 2), water: 1, paint: 0, dry: 0 };
    return {
      x,
      y,
      radius: Math.max(1.1, width / 2),
      water: (0.25 + 1.15 * wetness) * (1 - 0.75 * dry),
      paint: tool === 'water' ? 0 : load * 1.8 * (0.25 + 0.75 * left) * (1 + 0.2 * dry),
      dry,
    };
  }
}
