// Takes a picture of the painting, sharper or smaller than the screen shows it.
//
// A whole sheet at full detail is eight million pixels: far more than the Duo has drawn or
// read at once. So it is drawn in squares, and each is read in parts no larger than those
// that saving reads, one in a frame.
import { makeTarget, makeTexture } from './gl';

/** Pixels along one side of what is drawn at once. */
export const square = 512;
/** Pixels along one side of what is read at once: 262 KB. */
const part = 256;
/** Parts the chip is working on at the same time. */
const mostAsked = 2;

/** Pixels, counted from the top left of the picture. */
export interface Square {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Stops after each frame's worth. `drawSquare` draws this square of the picture into the
 * target that is in place, and `put` gets what was read, its rows from top to bottom.
 */
export function* takePicture(
  gl: WebGL2RenderingContext,
  { width, height }: { width: number; height: number },
  drawSquare: (target: WebGLFramebuffer, square: Square) => void,
  put: (pixels: Uint8ClampedArray<ArrayBuffer>, where: Square) => void,
  note: (what: string) => void,
): Generator<void, void> {
  const texture = makeTexture(gl, gl.RGBA8, square, square);
  const target = makeTarget(gl, [texture]);
  const spare = Array.from({ length: mostAsked }, () => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, part * part * 4, gl.STREAM_READ);
    return buffer;
  });
  // Left in place, this would catch every other reading.
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const asked: { buffer: WebGLBuffer; done: WebGLSync; where: Square }[] = [];

  const collect = () => {
    const first = asked[0];
    if (!first || gl.getSyncParameter(first.done, gl.SYNC_STATUS) !== gl.SIGNALED) return;
    asked.shift();
    gl.deleteSync(first.done);
    const { buffer, where } = first;
    const row = where.width * 4;
    const read = new Uint8ClampedArray(row * where.height);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, read);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    spare.push(buffer);
    // The chip counts rows from the bottom.
    const pixels = new Uint8ClampedArray(read.length);
    for (let y = 0; y < where.height; y += 1) {
      pixels.set(read.subarray(y * row, (y + 1) * row), (where.height - 1 - y) * row);
    }
    put(pixels, where);
  };

  try {
    for (let top = 0; top < height; top += square) {
      for (let left = 0; left < width; left += square) {
        const all = {
          x: left, y: top, width: Math.min(square, width - left), height: Math.min(square, height - top),
        };
        drawSquare(target, all);
        for (let y = 0; y < all.height; y += part) {
          for (let x = 0; x < all.width; x += part) {
            while (spare.length === 0) {
              collect();
              if (spare.length === 0) yield;
            }
            const buffer = spare.pop()!;
            const wide = Math.min(part, all.width - x);
            const tall = Math.min(part, all.height - y);
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
            gl.readPixels(x, all.height - y - tall, wide, tall, gl.RGBA, gl.UNSIGNED_BYTE, 0);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
            asked.push({ buffer, done, where: { x: left + x, y: top + y, width: wide, height: tall } });
            note('read picture');
            yield;
          }
        }
      }
    }
    while (asked.length > 0) {
      collect();
      if (asked.length > 0) yield;
    }
  } finally {
    asked.forEach(({ buffer, done }) => {
      gl.deleteSync(done);
      gl.deleteBuffer(buffer);
    });
    spare.forEach((buffer) => gl.deleteBuffer(buffer));
    gl.deleteFramebuffer(target);
    gl.deleteTexture(texture);
  }
}
