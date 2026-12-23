import type { BrushState, WatercolorEngine } from '../../engine';
import { platform } from '../../platform';
import { allPoints, toPenPoint } from '../pointer';
import { mediumTilt, SampleMaker, tiltFrom, type RawPoint } from './samples';

const pencilKey = 'field-book.pencil';

/** Connects the Pencil, a finger or a mouse to the engine. Returns a stop function. */
export function connectInput(
  canvas: HTMLCanvasElement,
  engine: WatercolorEngine,
  /** Null while the page paints by itself. */
  brush: () => BrushState | null,
  onPainting: (painting: boolean) => void,
): () => void {
  let activeId: number | null = null;
  let maker = new SampleMaker();
  // Once a Pencil has been used, fingers stop painting, so a resting hand is safe.
  let pencilSeen = platform.storage.read(pencilKey) === 'yes';

  const toRaw = (event: PointerEvent, box: DOMRect): RawPoint => {
    const pen = event.pointerType === 'pen' ? toPenPoint(event) : null;
    return {
      // The middle of the page sits in the middle of the canvas.
      x: event.clientX - box.left - box.width / 2,
      y: event.clientY - box.top - box.height / 2,
      time: event.timeStamp,
      tilt: pen ? tiltFrom(pen.altitude) : mediumTilt,
      azimuth: pen?.azimuth ?? 0,
    };
  };

  const down = (event: PointerEvent) => {
    const isPen = event.pointerType === 'pen';
    if (isPen && !pencilSeen) {
      pencilSeen = true;
      platform.storage.write(pencilKey, 'yes');
    }
    if (event.pointerType === 'touch' && pencilSeen) return;
    const state = brush();
    if (!state) return;
    if (activeId !== null) {
      if (!isPen) return;
      engine.endStroke(); // the Pencil takes over from a palm that landed first
    }
    activeId = event.pointerId;
    canvas.setPointerCapture(event.pointerId);
    maker = new SampleMaker();
    engine.beginStroke(state, maker.next(toRaw(event, canvas.getBoundingClientRect())));
    onPainting(true);
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== activeId) return;
    const box = canvas.getBoundingClientRect();
    engine.addSamples(allPoints(event).map((each) => maker.next(toRaw(each, box))));
  };

  const finish = (event: PointerEvent) => {
    if (event.pointerId !== activeId) return;
    activeId = null;
    engine.endStroke();
    onPainting(false);
  };

  // Without this, Safari may treat a stroke as the start of a scroll.
  const keepStill = (event: TouchEvent) => event.preventDefault();

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('touchstart', keepStill, { passive: false });
  canvas.addEventListener('touchmove', keepStill, { passive: false });
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', finish);
    canvas.removeEventListener('pointercancel', finish);
    canvas.removeEventListener('touchstart', keepStill);
    canvas.removeEventListener('touchmove', keepStill);
  };
}
