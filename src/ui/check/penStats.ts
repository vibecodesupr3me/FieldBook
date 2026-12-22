// Collects what the Pencil and any touches report. No screen code here, so it
// can be tested on its own.

export interface PenPoint {
  time: number; // milliseconds
  altitude: number; // radians above the screen: 0 lying flat, PI / 2 upright
  azimuth: number; // radians
}

export interface PenSummary {
  strokes: number;
  points: number;
  /** Points per second while drawing, counting the ones delivered between frames. */
  pointsPerSecond: number;
  /** Batches per second: how often the page is told about new points. */
  eventsPerSecond: number;
  /** Degrees from upright: 0 upright, 90 flat. Null before the first stroke. */
  tilt: { min: number; max: number } | null;
  /** How many of eight compass directions the Pencil has leaned towards. */
  directionsSeen: number;
  /** Strokes the browser cut short. */
  cancelled: number;
  touchesDuringStroke: number;
  touchesOutsideStroke: number;
}

const degrees = (radians: number) => (radians * 180) / Math.PI;

export const tiltDegrees = (altitude: number) => 90 - degrees(altitude);

export const directionDegrees = (azimuth: number) => (Math.round(degrees(azimuth)) + 360) % 360;

/** For browsers that report tiltX and tiltY (degrees) instead of altitude and azimuth. */
export function anglesFromTilt(tiltX: number, tiltY: number) {
  const x = Math.tan((tiltX * Math.PI) / 180);
  const y = Math.tan((tiltY * Math.PI) / 180);
  const azimuth = Math.atan2(y, x);
  return {
    altitude: Math.atan2(1, Math.hypot(x, y)),
    azimuth: azimuth < 0 ? azimuth + 2 * Math.PI : azimuth,
  };
}

export class PenStats {
  private strokes = 0;
  private points = 0;
  private events = 0;
  private drawingTime = 0;
  private tilt: { min: number; max: number } | null = null;
  private directions = new Set<number>();
  private cancelled = 0;
  private during = 0;
  private outside = 0;
  private lastTime: number | null = null; // null when the Pencil is up

  begin(point: PenPoint) {
    this.strokes += 1;
    this.lastTime = point.time;
    this.note(point);
  }

  /** One batch of points, as delivered by one pointer event. */
  add(points: PenPoint[]) {
    const last = points.at(-1);
    if (this.lastTime === null || !last) return;
    this.events += 1;
    this.points += points.length;
    this.drawingTime += Math.max(0, last.time - this.lastTime);
    this.lastTime = last.time;
    points.forEach((point) => this.note(point));
  }

  end(cancelled = false) {
    if (this.lastTime === null) return;
    this.lastTime = null;
    if (cancelled) this.cancelled += 1;
  }

  touch() {
    if (this.lastTime === null) this.outside += 1;
    else this.during += 1;
  }

  summary(): PenSummary {
    const perSecond = (count: number) =>
      this.drawingTime > 0 ? Math.round((count * 1000) / this.drawingTime) : 0;
    return {
      strokes: this.strokes,
      points: this.points,
      pointsPerSecond: perSecond(this.points),
      eventsPerSecond: perSecond(this.events),
      tilt: this.tilt && { min: Math.round(this.tilt.min), max: Math.round(this.tilt.max) },
      directionsSeen: this.directions.size,
      cancelled: this.cancelled,
      touchesDuringStroke: this.during,
      touchesOutsideStroke: this.outside,
    };
  }

  private note({ altitude, azimuth }: PenPoint) {
    const tilt = tiltDegrees(altitude);
    this.tilt = {
      min: Math.min(this.tilt?.min ?? tilt, tilt),
      max: Math.max(this.tilt?.max ?? tilt, tilt),
    };
    // Direction means nothing when the Pencil is almost upright.
    if (tilt > 10) this.directions.add(Math.round(directionDegrees(azimuth) / 45) % 8);
  }
}
