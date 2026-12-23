// The paint box. `color` is one normal coat on white paper, taken from the
// swatches in design/assets.

export interface Paint {
  id: string;
  name: string;
  color: readonly [number, number, number];
  /** 0 clear like stained glass, 1 chalky enough to cover what is below. */
  cover: number;
  /** 0 stays even, 1 gathers in the dips of the paper. */
  grain: number;
  /** 0 lifts off again easily, 1 stays where it lands. */
  stain: number;
}

const paint = (
  name: string,
  color: Paint['color'],
  cover: number,
  grain: number,
  stain: number,
): Paint => ({ id: name.toLowerCase(), name, color, cover, grain, stain });

/** The order is the paint's place in the engine's memory: add new ones at the end. */
export const paints: readonly Paint[] = [
  paint('Violet', [117, 71, 155], 0.1, 0.5, 0.5),
  paint('Coral', [237, 116, 78], 0.2, 0.3, 0.5),
  paint('Yellow', [246, 208, 70], 0.25, 0.2, 0.4),
  paint('Indigo', [54, 67, 115], 0.1, 0.45, 0.7),
  paint('Teal', [35, 154, 165], 0.1, 0.4, 0.6),
  paint('Cerulean', [74, 150, 195], 0.25, 0.65, 0.2),
  paint('Green', [117, 145, 67], 0.15, 0.4, 0.5),
  paint('Viridian', [41, 139, 127], 0.1, 0.65, 0.3),
  paint('Rose', [224, 85, 107], 0.1, 0.15, 0.8),
  paint('Ochre', [205, 155, 72], 0.3, 0.6, 0.3),
  paint('Umber', [115, 89, 74], 0.2, 0.65, 0.3),
  paint('Grey', [86, 92, 109], 0.2, 0.6, 0.4),
];
