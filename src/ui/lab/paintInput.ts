import type { BrushState, WatercolorEngine } from '../../engine';
import { platform, type Size } from '../../platform';
import { allPoints, toPenPoint } from '../pointer';
import { TwoFingers } from '../twoFingers';
import { pagePoint, pinched, type Point, type View } from '../view';
import { mediumTilt, SampleMaker, tiltFrom, type RawPoint } from './samples';

const pencilKey = 'field-book.pencil';
/** Milliseconds a finger waits before it paints, in case a second one follows. */
const waitForSecond = 100;

export interface Hands {
  sheet: Size;
  /** Null while the page paints by itself. */
  brush(): BrushState | null;
  view(): View;
  /** Two fingers move the page here. */
  onView(view: View): void;
  onPainting(painting: boolean): void;
  /** `hand` when it turned out to be the hand that holds the Pencil. */
  onMoving(moving: boolean, hand: boolean): void;
}

/** Connects the Pencil, fingers or a mouse to the engine. Returns a stop function. */
export function connectInput(canvas: HTMLCanvasElement, engine: WatercolorEngine, hands: Hands): () => void {
  let active: { id: number; type: string } | null = null; // what paints
  let maker = new SampleMaker();
  let first: { id: number; points: RawPoint[]; timer: ReturnType<typeof setTimeout> } | null = null;
  // Once a Pencil has been used, fingers stop painting, so a resting hand is safe.
  let pencilSeen = platform.storage.read(pencilKey) === 'yes';

  const fingers = new TwoFingers((view, from, to) => {
    const { width, height } = canvas.getBoundingClientRect();
    return pinched(view, from, to, { width, height }, hands.sheet);
  });

  /** Counted from the middle of the canvas. */
  const spot = (event: PointerEvent, box = canvas.getBoundingClientRect()): Point => ({
    x: event.clientX - box.left - box.width / 2,
    y: event.clientY - box.top - box.height / 2,
  });

  const toRaw = (event: PointerEvent, box: DOMRect): RawPoint => {
    const pen = event.pointerType === 'pen' ? toPenPoint(event) : null;
    return {
      ...pagePoint(hands.view(), spot(event, box)),
      time: event.timeStamp,
      tilt: pen ? tiltFrom(pen.altitude) : mediumTilt,
      azimuth: pen?.azimuth ?? 0,
    };
  };

  const forgetFirst = () => {
    clearTimeout(first?.timer);
    first = null;
  };

  const paint = (id: number, type: string, points: RawPoint[]) => {
    const state = hands.brush();
    if (!state) return;
    active = { id, type };
    maker = new SampleMaker();
    const [start, ...more] = points.map((point) => maker.next(point));
    engine.beginStroke(state, start!);
    if (more.length > 0) engine.addSamples(more);
    hands.onPainting(true);
  };

  const stopPainting = () => {
    if (!active) return;
    active = null;
    engine.endStroke();
    hands.onPainting(false);
  };

  const startFirst = () => {
    if (!first) return;
    const { id, points } = first;
    forgetFirst();
    paint(id, 'touch', points);
  };

  const wasHand = (time: number) => {
    const { moving } = fingers;
    const back = fingers.wasHand(time);
    if (back) hands.onView(back);
    if (moving) hands.onMoving(false, back !== null);
  };

  const touchDown = (event: PointerEvent) => {
    if (active && active.type !== 'touch') return; // the hand that holds the Pencil
    fingers.down(event.pointerId, spot(event), hands.view());
    if (fingers.count > 1) {
      forgetFirst();
      stopPainting();
    } else if (!pencilSeen) {
      const points = [toRaw(event, canvas.getBoundingClientRect())];
      first = { id: event.pointerId, points, timer: setTimeout(startFirst, waitForSecond) };
    }
  };

  const down = (event: PointerEvent) => {
    const { pointerId: id, pointerType: type } = event;
    if (type === 'touch') return touchDown(event);
    if (type === 'pen') {
      if (!pencilSeen) platform.storage.write(pencilKey, 'yes');
      pencilSeen = true;
      // It takes over from a hand that landed first.
      forgetFirst();
      wasHand(event.timeStamp);
      stopPainting();
    }
    if (active || first || fingers.count > 1) return;
    canvas.setPointerCapture(id);
    paint(id, type, [toRaw(event, canvas.getBoundingClientRect())]);
  };

  const move = (event: PointerEvent) => {
    const { pointerId: id } = event;
    if (id === active?.id || id === first?.id) {
      const box = canvas.getBoundingClientRect();
      const points = allPoints(event).map((each) => toRaw(each, box));
      if (first) first.points.push(...points);
      else engine.addSamples(points.map((point) => maker.next(point)));
    }
    if (event.pointerType !== 'touch') return;
    const { moving } = fingers;
    const next = fingers.move(id, spot(event), event.timeStamp);
    if (!next) return;
    if (!moving) hands.onMoving(true, false);
    hands.onView(next);
  };

  const lift = (event: PointerEvent) => {
    const { pointerId: id } = event;
    if (id === first?.id) startFirst(); // a short tap still leaves a dot
    if (id === active?.id) stopPainting();
    const { moving } = fingers;
    fingers.up(id, hands.view());
    if (moving && !fingers.moving) hands.onMoving(false, false);
  };

  /** The phone took these touches back, as it does with the side of a hand. */
  const cancel = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && fingers.count > 1) wasHand(event.timeStamp);
    lift(event);
  };

  // Without this, Safari may treat a stroke as the start of a scroll.
  const keepStill = (event: TouchEvent) => event.preventDefault();

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('touchstart', keepStill, { passive: false });
  canvas.addEventListener('touchmove', keepStill, { passive: false });
  return () => {
    forgetFirst();
    if (fingers.moving) hands.onMoving(false, false);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', lift);
    canvas.removeEventListener('pointercancel', cancel);
    canvas.removeEventListener('touchstart', keepStill);
    canvas.removeEventListener('touchmove', keepStill);
  };
}
