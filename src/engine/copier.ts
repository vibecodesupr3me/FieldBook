// Reads the painting off the graphics chip in small squares, so it can be kept.
//
// Wet paint moves on while it is being read, and one square only makes sense next to
// its neighbors of the same moment. So a copy first freezes the wet layer in textures
// of its own. The finished picture never influences the water, so it is read as it is
// by then, and every piece says at which step that was.
import { makeTarget, makeTexture, type Rect } from './gl';
import { areaOf, pieceCount, pieceSize, piecesIn, scaled } from './pieces';
import type { CopyReceiver, EngineState, Piece } from './types';

/** Steps of paint time between copies: what has to be painted again after a crash. */
const copyEvery = 300;
/** Pieces the chip is working on at the same time. */
const mostAsked = 2;
/** Pieces the receiver may still be busy with. */
const mostUnkept = 4;

/** The painting as it is now. */
export interface Moment {
  step: number;
  /** Nothing is wet or waiting. */
  still: boolean;
  /** W, P0-2, D0-2 */
  textures: WebGLTexture[];
  /** Which of those can hold anything. */
  used: boolean[];
  /** The only parts of the wet layer that are not blank, in cells. */
  wet(): Rect[];
  /** What the engine knows besides the textures. */
  state(): EngineState;
}

type Place = Pick<Piece, 'layer' | 'index'>;

interface Asked extends Omit<Piece, 'parts'> {
  buffer: WebGLBuffer;
  done: WebGLSync;
  /** Numbers in each part, 0 for a part that is not used. */
  lengths: number[];
}

export class Copier {
  private readonly frozen: { texture: WebGLTexture; target: WebGLFramebuffer }[];
  private readonly source: WebGLFramebuffer;
  private readonly type: number;
  private readonly bytes: number;
  /** Pieces of the finished picture that changed since they were last read. */
  private readonly changedPieces: Uint8Array;
  private spare: WebGLBuffer[] = [];
  private asked: Asked[] = [];
  private queue: Place[] | null = null;
  private used: boolean[] = [];
  private copied: number | null = null;
  private unkept = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly columns: number,
    private readonly rows: number,
    /** Pixels in a cell of the finished picture. */
    private readonly detail: number,
    private readonly finished: WebGLFramebuffer,
    private readonly receiver: CopyReceiver,
    private readonly note: (what: string) => void,
  ) {
    this.frozen = Array.from({ length: 7 }, () => {
      const texture = makeTexture(gl, gl.RGBA16F, columns, rows);
      return { texture, target: makeTarget(gl, [texture]) };
    });
    this.source = gl.createFramebuffer();
    this.changedPieces = new Uint8Array(pieceCount(columns, rows));
    // Half numbers are what the textures hold. Whole ones work everywhere, at twice the size.
    gl.bindFramebuffer(gl.FRAMEBUFFER, finished);
    const half = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.HALF_FLOAT;
    this.type = half ? gl.HALF_FLOAT : gl.FLOAT;
    this.bytes = half ? 2 : 4;
  }

  /** The finished picture changed here, in its own pixels. */
  changed(pixels: Rect) {
    for (const index of piecesIn(scaled(pixels, 1 / this.detail), this.columns)) {
      this.changedPieces[index] = 1;
    }
  }

  /**
   * One frame's worth of reading. Never call this during a stroke. True while there is
   * more to do.
   */
  work(moment: Moment): boolean {
    this.collect();
    if (!this.queue) {
      // The copy before must be stored to its very end, so two are never on their way at once.
      if (this.unkept > 0) return true;
      const last = this.copied;
      if (moment.step === (last ?? 0)) return false;
      if (last !== null && !moment.still && moment.step - last < copyEvery) return true;
      this.freeze(moment);
    }
    const { queue } = this;
    if (queue && queue.length > 0) {
      if (this.asked.length < mostAsked && this.asked.length + this.unkept < mostUnkept) {
        this.ask(queue.shift()!, moment.step);
      }
    } else if (this.asked.length === 0 && this.unkept === 0) {
      this.queue = null;
      this.waitFor(this.receiver.end());
    }
    return true;
  }

  stop() {
    const { gl } = this;
    this.asked.forEach(({ buffer, done }) => {
      gl.deleteSync(done);
      gl.deleteBuffer(buffer);
    });
    this.spare.forEach((buffer) => gl.deleteBuffer(buffer));
    this.frozen.forEach(({ texture, target }) => {
      gl.deleteFramebuffer(target);
      gl.deleteTexture(texture);
    });
    gl.deleteFramebuffer(this.source);
    this.asked = [];
    this.spare = [];
    this.queue = null;
  }

  private waitFor(storing: Promise<void>, failed = () => {}) {
    this.unkept += 1;
    const over = () => (this.unkept -= 1);
    storing.then(over, () => {
      over();
      failed();
    });
  }

  private freeze({ step, textures, used, wet, state }: Moment) {
    const { gl } = this;
    const wetPieces = [...new Set(wet().flatMap((rect) => piecesIn(rect, this.columns)))];
    if (wetPieces.length > 0) {
      // Whole pieces, also where only a corner of one is wet: all of it is read.
      const areas = wetPieces.map((index) => areaOf(index, this.columns, this.rows));
      const x = Math.min(...areas.map((r) => r.x));
      const y = Math.min(...areas.map((r) => r.y));
      const right = Math.max(...areas.map((r) => r.x + r.width));
      const top = Math.max(...areas.map((r) => r.y + r.height));
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.source);
      this.frozen.forEach(({ target }, i) => {
        if (!used[i]) return;
        gl.framebufferTexture2D(
          gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[i]!, 0,
        );
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target);
        gl.blitFramebuffer(x, y, right, top, x, y, right, top, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      });
      this.note('freeze');
    }
    const dryPieces = [...this.changedPieces.keys()].filter((index) => this.changedPieces[index]);
    this.used = [...used];
    this.copied = step;
    this.queue = [
      ...wetPieces.map((index): Place => ({ layer: 'wet', index })),
      ...dryPieces.map((index): Place => ({ layer: 'dry', index })),
    ];
    this.receiver.begin({ step, pieces: this.queue, state: state() });
  }

  /** Asks the chip for one piece, without waiting for it. */
  private ask({ layer, index }: Place, now: number) {
    const { gl } = this;
    const wet = layer === 'wet';
    const area = scaled(areaOf(index, this.columns, this.rows), wet ? 1 : this.detail);
    const { x, y, width, height } = area;
    const numbers = width * height * 4;
    const lengths = wet ? this.used.map((used) => (used ? numbers : 0)) : [numbers];

    let buffer = this.spare.pop();
    if (!buffer) {
      buffer = gl.createBuffer();
      const most = pieceSize ** 2 * 4 * Math.max(this.frozen.length, this.detail ** 2);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, most * this.bytes, gl.STREAM_READ);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    let offset = 0;
    lengths.forEach((length, i) => {
      if (length === 0) return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, wet ? this.frozen[i]!.target : this.finished);
      gl.readPixels(x, y, width, height, gl.RGBA, this.type, offset);
      offset += length * this.bytes;
    });
    // Left in place, this would catch every later reading.
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    if (!wet) this.changedPieces[index] = 0;
    const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    this.asked.push({ layer, index, step: wet ? this.copied! : now, buffer, done, lengths });
    this.note(`read ${layer} ${index}`);
  }

  /** Takes over the pieces that the chip has finished. */
  private collect() {
    const { gl } = this;
    for (;;) {
      const first = this.asked[0];
      if (!first || gl.getSyncParameter(first.done, gl.SYNC_STATUS) !== gl.SIGNALED) return;
      this.asked.shift();
      gl.deleteSync(first.done);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, first.buffer);
      let offset = 0;
      const parts = first.lengths.map((length) => {
        if (length === 0) return null;
        const part = this.bytes === 2 ? new Uint16Array(length) : new Float32Array(length);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, offset, part);
        offset += part.byteLength;
        return part.some((value) => value !== 0) ? part : null;
      });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      // What is read while the graphics vanish is all zeros, which would look like bare paper.
      if (gl.isContextLost()) return;
      this.spare.push(first.buffer);
      const { layer, index, step } = first;
      // A piece of the finished picture that could not be stored has to be read again.
      this.waitFor(this.receiver.keep({ layer, index, step, parts }), () => {
        if (layer === 'dry') this.changedPieces[index] = 1;
      });
    }
  }
}
