// The seven behaviors from docs/ENGINE.md, each painted by the page itself.
import type { BrushState, Tool, WatercolorEngine } from '../../engine';

type Point = [x: number, y: number];

interface Hand {
  /** Paints a line at a natural pace. Points are measured from the middle of the demo. */
  paint(paintId: string, points: Point[], options?: Partial<Look>): Promise<void>;
  /** Shows this many seconds of drying, sped up. */
  wait(seconds: number): Promise<void>;
  dry(): Promise<void>;
}

interface Look {
  tool: Tool;
  size: number;
  water: number;
  load: number;
  tilt: number;
  /** Page units per second. */
  speed: number;
}

export interface Demo {
  name: string;
  /** What to look for. */
  look: string;
  run(hand: Hand): Promise<void>;
}

const clean = { tool: 'water', water: 1 } as const;

export const demos: readonly Demo[] = [
  {
    name: 'Flat wash',
    look: 'Four wet strokes join into one mostly even tone.',
    async run({ paint, wait }) {
      for (const y of [-60, -20, 20, 60]) {
        await paint('cerulean', [[-110, y], [110, y]], { size: 62, load: 0.4 });
      }
      await wait(65);
    },
  },
  {
    name: 'Dark edges',
    look: 'As it dries, paint gathers at the rim.',
    async run({ paint, wait }) {
      await paint('rose', [[-80, 0], [80, 0]], { size: 130, load: 0.35, water: 1 });
      await wait(75);
    },
  },
  {
    name: 'Wet into wet',
    look: 'The same stroke: soft on wet paper above, crisp on dry paper below.',
    async run({ paint, wait }) {
      await paint('', [[-90, -50], [90, -50]], { ...clean, size: 100 });
      await paint('violet', [[-80, -50], [80, -50]], { size: 26 });
      await paint('violet', [[-80, 50], [80, 50]], { size: 26 });
      await wait(65);
    },
  },
  {
    name: 'Bloom',
    look: 'Water dropped into a damp wash pushes the paint out into a rough ring.',
    async run({ paint, wait }) {
      await paint('indigo', [[-60, 0], [60, 0]], { size: 150, load: 0.45 });
      await wait(30);
      await paint('', [[-4, 0], [4, 2]], { ...clean, size: 60 });
      await wait(60);
    },
  },
  {
    name: 'Granulation',
    look: 'Cerulean settles into the dips of the paper. Rose below stays smooth. Try it on Rough.',
    async run({ paint, wait }) {
      await paint('cerulean', [[-100, -45], [100, -45]], { size: 76, load: 0.45 });
      await paint('rose', [[-100, 45], [100, 45]], { size: 76, load: 0.45 });
      await wait(65);
    },
  },
  {
    name: 'Glazing',
    look: 'Cerulean over dry Yellow turns it green. The yellow stays where it was.',
    async run({ paint, wait, dry }) {
      await paint('yellow', [[-110, 0], [110, 0]], { size: 90 });
      await wait(20);
      await dry();
      await paint('cerulean', [[-20, -90], [20, 90]], { size: 76 });
      await wait(65);
    },
  },
  {
    name: 'Dry brush',
    look: 'Fast strokes catch only the high points. The slow one below covers everything.',
    async run({ paint, wait }) {
      await paint('umber', [[-110, -50], [110, -60]], { size: 60, speed: 3400 });
      await paint('umber', [[-110, 45], [110, 40]], { size: 60 });
      await wait(60);
    },
  },
];

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

export function makeHand(engine: WatercolorEngine, middle: { x: number; y: number }): Hand {
  return {
    async paint(paintId, points, options = {}) {
      const look: Look = { tool: 'brush', size: 60, water: 0.75, load: 0.55, tilt: 1, speed: 420, ...options };
      const brush: BrushState = {
        tool: look.tool,
        size: look.size,
        mix: paintId ? [{ paintId, amount: 1 }] : [],
        water: look.water,
        load: look.load,
      };
      let time = 0;
      const at = (x: number, y: number) => ({
        x: middle.x + x, y: middle.y + y, tilt: look.tilt, azimuth: 0, speed: look.speed, time,
      });
      engine.beginStroke(brush, at(...points[0]!));
      for (let i = 1; i < points.length; i += 1) {
        const [x, y] = points[i - 1]!;
        const [toX, toY] = points[i]!;
        const frames = Math.max(1, Math.ceil((Math.hypot(toX - x, toY - y) / look.speed) * 60));
        for (let n = 1; n <= frames; n += 1) {
          await frame();
          time += 1000 / 60;
          engine.addSamples([at(x + ((toX - x) * n) / frames, y + ((toY - y) * n) / frames)]);
        }
      }
      engine.endStroke();
      await frame();
    },
    async wait(seconds) {
      // Fifteen times faster than real drying. Each step is the same as always.
      for (let done = 0; done < seconds * 60; done += 15) {
        engine.advance(15);
        await frame();
      }
    },
    async dry() {
      engine.dryNow();
      // Dry paint joins the finished picture within a second.
      engine.advance(70);
      await frame();
    },
  };
}
