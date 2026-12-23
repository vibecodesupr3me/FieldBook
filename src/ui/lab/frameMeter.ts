export interface FrameSummary {
  perSecond: number;
  /** Milliseconds of the slowest frame. */
  slowest: number;
  frames: number;
}

/** Collects the time between frames while something is going on. */
export class FrameMeter {
  private gaps: number[] = [];
  private last: number | null = null;

  frame(time: number) {
    if (this.last !== null) this.gaps.push(time - this.last);
    this.last = time;
  }

  /** The next gap does not count, because nothing was being measured. */
  pause() {
    this.last = null;
  }

  summary(): FrameSummary | null {
    const { length } = this.gaps;
    if (length === 0) return null;
    const total = this.gaps.reduce((sum, gap) => sum + gap, 0);
    return {
      perSecond: Math.round((length * 1000) / total),
      slowest: Math.round(this.gaps.reduce((most, gap) => Math.max(most, gap), 0)),
      frames: length,
    };
  }
}
