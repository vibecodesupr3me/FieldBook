import { useEffect, useRef } from 'react';
import { anglesFromTilt, tiltDegrees, type PenPoint, type PenStats } from './penStats';

interface Dot {
  x: number;
  y: number;
  width: number;
}

export type Stroke = Dot[];

interface Props {
  stats: PenStats;
  strokes: Stroke[];
  onPen(point: PenPoint): void;
}

const inkColor = '#2A2230';

function toPenPoint(event: PointerEvent): PenPoint {
  const angles =
    typeof event.altitudeAngle === 'number'
      ? { altitude: event.altitudeAngle, azimuth: event.azimuthAngle }
      : anglesFromTilt(event.tiltX, event.tiltY);
  return { time: event.timeStamp, ...angles };
}

/** Everything that happened since the last frame, not only the newest point. */
function allPoints(event: PointerEvent): PointerEvent[] {
  const points = event.getCoalescedEvents?.() ?? [];
  return points.length > 0 ? points : [event];
}

function drawSegment(ctx: CanvasRenderingContext2D, from: Dot, to: Dot) {
  ctx.lineWidth = to.width;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
}

export function ScribblePad({ stats, strokes, onPen }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let activeId: number | null = null;
    let stroke: Stroke = [];

    const redraw = () => {
      const ratio = window.devicePixelRatio;
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.strokeStyle = inkColor;
      ctx.lineCap = 'round';
      for (const dots of strokes) dots.forEach((dot, i) => drawSegment(ctx, dots[i - 1] ?? dot, dot));
    };

    const toDot = (event: PointerEvent, box: DOMRect): Dot => ({
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      // A finger or mouse draws at a medium tilt.
      width: 2 + (event.pointerType === 'pen' ? tiltDegrees(toPenPoint(event).altitude) : 40) / 3,
    });

    const down = (event: PointerEvent) => {
      const isPen = event.pointerType === 'pen';
      // The Pencil takes over from a palm that landed first.
      if (activeId !== null && !isPen) return;
      activeId = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
      const dot = toDot(event, canvas.getBoundingClientRect());
      stroke = [dot];
      strokes.push(stroke);
      drawSegment(ctx, dot, dot);
      if (isPen) {
        const point = toPenPoint(event);
        stats.begin(point);
        onPen(point);
      }
    };

    const move = (event: PointerEvent) => {
      if (event.pointerId !== activeId) return;
      const events = allPoints(event);
      const box = canvas.getBoundingClientRect();
      for (const each of events) {
        const dot = toDot(each, box);
        drawSegment(ctx, stroke.at(-1) ?? dot, dot);
        stroke.push(dot);
      }
      if (event.pointerType === 'pen') {
        const points = events.map(toPenPoint);
        stats.add(points);
        onPen(points.at(-1)!);
      }
    };

    const finish = (event: PointerEvent) => {
      if (event.pointerId !== activeId) return;
      activeId = null;
      if (event.pointerType === 'pen') stats.end(event.type === 'pointercancel');
    };

    // Without this, Safari may treat a stroke as the start of a scroll.
    const keepStill = (event: TouchEvent) => event.preventDefault();

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('touchstart', keepStill, { passive: false });
    canvas.addEventListener('touchmove', keepStill, { passive: false });
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    redraw();
    return () => {
      observer.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', finish);
      canvas.removeEventListener('pointercancel', finish);
      canvas.removeEventListener('touchstart', keepStill);
      canvas.removeEventListener('touchmove', keepStill);
    };
  }, [stats, strokes, onPen]);

  return <canvas ref={canvasRef} className="pad" aria-label="Scribble area" />;
}
