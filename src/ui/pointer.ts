// Reads the Pencil from browser events, for every page that uses it.
import { anglesFromTilt, type PenPoint } from './check/penStats';

export function toPenPoint(event: PointerEvent): PenPoint {
  const angles =
    typeof event.altitudeAngle === 'number'
      ? { altitude: event.altitudeAngle, azimuth: event.azimuthAngle }
      : anglesFromTilt(event.tiltX, event.tiltY);
  return { time: event.timeStamp, ...angles };
}

/** Everything that happened since the last frame, not only the newest point. */
export function allPoints(event: PointerEvent): PointerEvent[] {
  const points = event.getCoalescedEvents?.() ?? [];
  return points.length > 0 ? points : [event];
}
