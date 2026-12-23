// How the page is divided into the small squares that are stored.
import type { Rect } from './gl';

/** Of a sheet, in cells. */
export interface Size {
  columns: number;
  rows: number;
}

/** Cells along one side. The Duo read squares of this size without trouble. */
export const pieceSize = 64;

const wide = (columns: number) => Math.ceil(columns / pieceSize);

export const pieceCount = (columns: number, rows: number) => wide(columns) * Math.ceil(rows / pieceSize);

/** The pieces that this part of the page, in cells, lies in. */
export function piecesIn({ x, y, width, height }: Rect, columns: number): number[] {
  const found: number[] = [];
  for (let row = Math.floor(y / pieceSize); row * pieceSize < y + height; row += 1) {
    for (let column = Math.floor(x / pieceSize); column * pieceSize < x + width; column += 1) {
      found.push(row * wide(columns) + column);
    }
  }
  return found;
}

/** Where a piece lies, in cells. The last ones each way are smaller. */
export function areaOf(index: number, columns: number, rows: number): Rect {
  const x = (index % wide(columns)) * pieceSize;
  const y = Math.floor(index / wide(columns)) * pieceSize;
  return { x, y, width: Math.min(pieceSize, columns - x), height: Math.min(pieceSize, rows - y) };
}

/** Where the squares of a smaller sheet lie on a larger one around it, for squares of this side. */
export function placedOn(small: Size, large: Size, side: number): (index: number) => number {
  const right = (large.columns - small.columns) / 2 / side;
  const down = (large.rows - small.rows) / 2 / side;
  if (right < 0 || down < 0 || !Number.isInteger(right) || !Number.isInteger(down)) {
    throw new Error('This painting does not fit on the paper.');
  }
  const across = Math.ceil(small.columns / side);
  return (index) =>
    (Math.floor(index / across) + down) * Math.ceil(large.columns / side) + (index % across) + right;
}

export const scaled = (r: Rect, by: number): Rect => ({
  x: r.x * by,
  y: r.y * by,
  width: r.width * by,
  height: r.height * by,
});
