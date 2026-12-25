// A sheet of paper on the screen: lends the graphics, brings the painting back, keeps it while
// it changes, and connects the Pencil. The painting screen and the lab share it.
import { useEffect, useRef, useState } from 'react';
import {
  createEngine, GraphicsProblem, type BrushState, type CopyReceiver, type History, type PaperKind,
  type WatercolorEngine,
} from '../engine';
import { platform } from '../platform';
import type { Diary } from './diary';
import { drawingRatio, page } from './drawingSize';
import { FrameMeter } from './frameMeter';
import { allStored, Keeper, openLast } from './keeper';
import { squareFor } from './pages';
import { connectInput } from './paintInput';
import { settle } from './settle';
import { applySettings, type Settings } from './settings';
import { home, onPaper, type View } from './view';

/**
 * `last` is the page on the desk, and `new` puts another one there. So does `demo`, but that one
 * goes again unless the person paints on it. `test` leaves everything alone.
 */
export type SheetKind = 'last' | 'new' | 'demo' | 'test';

export interface SheetProblem {
  message: string;
  detail: string;
}

interface SheetUser {
  log: Diary;
  settings: Settings;
  wetMap: boolean;
  /** Null while the page paints by itself. */
  brush(): BrushState | null;
  /** Something to tell the person, `waiting` when it ends by itself. Null when it is over. */
  say(message: string | null, waiting?: boolean): void;
  /** The sheet is opened anew, whatever was going on. */
  onRestart?(): void;
}

/** Waits before asking the phone for graphics memory again, in milliseconds. */
const patience = [100, 100, 1500, 1500, 3000];
/** A pause this long is a stage for the replay, in milliseconds. */
const stagePause = 6000;
/** Pixels along the long side of a stage's picture. */
const stageSize = 512;
/** The same for the picture in the month. It is as sharp there as the screen of the Duo. */
const tileSize = 384;
/** And for the large one on Home: four of the squares that the engine makes a picture from. */
const largeSize = 1024;
/** After losing the graphics this often in a minute, the person decides what happens. */
const mostRecoveries = 2;

/** For the speed test: the reading has to go on, but nothing may change the painting. */
const nowhere = (): CopyReceiver => {
  const kept = new Set<string>();
  return {
    did() {},
    begin() {},
    has: (index, version) => kept.has(`${index}/${version}`),
    keep: async ({ index, version }) => void kept.add(`${index}/${version}`),
    end: async () => {},
  };
};

export function useSheet(options: SheetUser, first: 'last' | 'new' = 'last') {
  const { log, settings, wetMap } = options;
  const user = useRef(options);
  user.current = options;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Null until the sheet is ready. */
  const engineRef = useRef<WatercolorEngine | null>(null);
  const keeperRef = useRef<Keeper | null>(null);
  // Each try gets a new canvas, because one that was refused stays refused.
  const [sheet, setSheet] = useState<{ number: number; kind: SheetKind }>({ number: 0, kind: first });
  const [paper, setPaper] = useState<PaperKind>('cold');
  const [problem, setProblem] = useState<SheetProblem | null>(null);
  const [status, setStatus] = useState('');
  const [unsaved, setUnsaved] = useState(false);
  const [empty, setEmpty] = useState(true);
  const [history, setHistory] = useState<Pick<History, 'back' | 'forward'>>({ back: 0, forward: 0 });
  const [shown, setShown] = useState({ percent: 100, away: false }); // away from the usual view
  // For the log: what was going on when something went wrong.
  const doing = useRef('painting');
  const sheetTime = useRef(0);
  const sheetReady = useRef<((engine: WatercolorEngine | null) => void) | null>(null);
  const newest = useRef<WatercolorEngine | null>(null); // also while it is still starting
  const recoveries = useRef<number[]>([]);
  const triesLeft = useRef([...patience]);
  const changed = useRef(0); // when the painting changed last, or 0 when its stage is kept
  const meter = useRef(new FrameMeter());
  const copyMeter = useRef(new FrameMeter()); // between strokes, while a copy is made
  const moveMeter = useRef(new FrameMeter()); // while two fingers move the page
  const moved = useRef({ times: 0, hand: 0 }); // for the report
  const undone = useRef({ undo: 0, redo: 0, again: 0, slowest: 0 }); // for the report
  const viewRef = useRef<View>(home);

  const lookBack = () => {
    const { back = 0, forward = 0 } = engineRef.current?.history() ?? {};
    setHistory((was) => (was.back === back && was.forward === forward ? was : { back, forward }));
    setEmpty(keeperRef.current?.loose ?? true);
    const { x, y, zoom } = viewRef.current;
    const percent = Math.round(zoom * 100);
    const away = percent !== 100 || Math.hypot(x, y) > 1;
    setShown((was) => (was.percent === percent && was.away === away ? was : { percent, away }));
  };

  /** Shows this part of the sheet, or the nearest that has nothing but paper on the screen. */
  const show = (engine: WatercolorEngine, view: View) => {
    const { clientWidth: width, clientHeight: height } = canvasRef.current!;
    viewRef.current = onPaper(view, { width, height }, page);
    engine.setView(viewRef.current);
  };

  const showAll = () => {
    if (engineRef.current) show(engineRef.current, home);
    lookBack();
  };

  const travel = (way: 'undo' | 'redo') => {
    const engine = engineRef.current;
    if (!engine) return;
    const start = performance.now();
    engine[way]();
    changed.current = start;
    undone.current[way] += 1;
    const again = engine.history().working;
    const follow = () => {
      if (engineRef.current !== engine) return;
      if (engine.history().working) return void requestAnimationFrame(follow);
      lookBack();
      const took = Math.round(performance.now() - start);
      undone.current.slowest = Math.max(undone.current.slowest, took);
      if (!again) return;
      undone.current.again += 1;
      log.add(`${way} had to be painted again, ${took} ms`);
    };
    follow();
  };

  const dryNow = () => {
    engineRef.current?.dryNow();
    changed.current = performance.now();
  };

  /**
   * Makes the picture for the month anew, and the one for Home when the person leaves. Not that
   * one at a pause, because strokes wait while a picture is made. Resolves when it is stored.
   */
  const keepPicture = async (leaving = false) => {
    const [engine, keeper] = [engineRef.current, keeperRef.current];
    if (!engine || !keeper || keeper.loose) return;
    const area = squareFor(keeper.about.box, page);
    await keeper.keepPicture(await engine.exportImage({ longEdge: tileSize, area }));
    if (leaving) await keeper.keepLarge(await engine.exportImage({ longEdge: largeSize, area }));
  };

  /**
   * A new sheet is a new engine on a new canvas. Resolves when it is ready, or to null when
   * another sheet was opened instead: a test must never paint on that one.
   */
  const openSheet = (kind: SheetKind, onPaper: PaperKind = paper) =>
    new Promise<WatercolorEngine | null>((resolve) => {
      sheetReady.current?.(null);
      sheetReady.current = resolve;
      sheetTime.current = performance.now();
      triesLeft.current = [...patience];
      setProblem(null);
      setPaper(onPaper);
      setSheet(({ number }) => ({ number: number + 1, kind }));
    });

  const startAgain = () => {
    user.current.onRestart?.();
    recoveries.current = [];
    void openSheet('last');
  };

  useEffect(
    () =>
      platform.onLeave(() => {
        log.add('left the page');
        keeperRef.current?.flush();
        newest.current?.stop();
      }, startAgain),
    [],
  );

  useEffect(() => {
    void platform.files.protect().then((sure) => log.add(`storage ${sure ? 'protected' : 'not protected'}`));
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const keeper = sheet.kind === 'test' ? null : new Keeper(platform.files);
    keeperRef.current = keeper;
    let gone = false;
    let strokes = 0;
    let cameBack = 0;
    let strokeTime = 0;
    const engine = createEngine({
      copyTo: keeper ?? nowhere(),
      onProblem: (message) => {
        gone = true;
        const now = performance.now();
        const ago = (when: number) => (when ? `${((now - when) / 1000).toFixed(1)} s` : 'never');
        log.add(
          `lost during ${doing.current}; back in front ${ago(cameBack)} ago, new sheet ${ago(sheetTime.current)} ago, stroke ${strokes} began ${ago(strokeTime)} ago; ${keeper?.progress() ?? 'not kept'}`,
        );
        for (const line of engine.workReport()) log.add(`  ${line}`);
        // Bring the painting back without asking, unless that goes wrong again and again.
        const time = Date.now();
        recoveries.current = recoveries.current.filter((when) => time - when < 60_000);
        if (recoveries.current.length < mostRecoveries) {
          recoveries.current.push(time);
          void openSheet('last');
        } else setProblem({ message, detail: 'context lost while in use' });
      },
    });
    newest.current = engine;
    if (sheet.kind === 'new' || sheet.kind === 'demo') {
      viewRef.current = home;
      changed.current = 0;
    }
    setStatus(''); // not known until the sheet is ready
    lookBack();
    let retry: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    let painting = false;
    let moving = false;
    let frame = 0;
    let disconnect = () => {};
    const started = performance.now();
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const ratio = drawingRatio({ width, height }, window.devicePixelRatio);
      log.add(`paper ${width} x ${height} at ${ratio.toFixed(2)}`);
      // A test always sees the same.
      if (sheet.kind === 'test') engine.setView(home);
      else show(engine, viewRef.current);
      engine.resize(width, height, ratio);
      lookBack();
    };
    // iOS shrinks the page for a moment while the person leaves. Making new paper
    // just then is wasted work at the worst time, so wait until things are calm.
    let inUse = true;
    let fitted = '';
    const size = settle(
      () => {
        const now = `${canvas.clientWidth} x ${canvas.clientHeight}`;
        if (now !== fitted) fit();
        fitted = now;
      },
      () => inUse && !gone,
      300,
    );
    const observer = new ResizeObserver(size.nudge);

    // Never ask for graphics from the background: iOS refuses, and may go on refusing.
    let stopWaiting = () => {};
    const inFront = new Promise<void>((resolve) => {
      if (platform.isInFront()) return resolve();
      log.add('waiting to be in front');
      stopWaiting = platform.onFrontChange((now) => now && resolve());
    });
    const stopFront = platform.onFrontChange((now) => {
      log.add(now ? 'came to the front' : 'went to the background');
      meter.current.pause();
      copyMeter.current.pause();
      moveMeter.current.pause();
      inUse = now;
      if (now) cameBack = performance.now();
      if (now && changed.current) changed.current = cameBack; // leave the graphics in peace first
      if (now) engine.wake();
      else {
        keeper?.flush();
        engine.rest();
      }
      if (now && engineRef.current) size.nudge();
    });

    const lookUp = async () => {
      const start = performance.now();
      try {
        // Also before a new sheet, or the one before could be lost on the way to its place.
        await allStored(platform.files);
        const opened = sheet.kind === 'last' ? await openLast(platform.files) : null;
        log.add(`storage read in ${((performance.now() - start) / 1000).toFixed(1)} s`);
        return opened;
      } catch (error) {
        log.add(`storage: ${String(error)}`);
        throw new Error('The phone could not open your stored painting. It may be full. Nothing was deleted.');
      }
    };

    inFront
      .then(async () => {
        stopWaiting();
        const opened = keeper && !left ? await lookUp() : null;
        if (left) return;
        const onSheet = { ...page, paper: opened?.latest.sheet.paper ?? paper };
        await engine.start(canvas, onSheet);
        if (left) return;
        log.add(`graphics granted, ${onSheet.paper} paper`);
        setPaper(onSheet.paper);
        if (triesLeft.current.length < patience.length) user.current.say(null);
        if (opened) keeper!.resume(opened, onSheet);
        else keeper?.startNew(onSheet, sheet.kind === 'demo');
        fit();
        fitted = `${canvas.clientWidth} x ${canvas.clientHeight}`;
        if (!platform.isInFront()) engine.rest(); // left while it was starting
        if (opened) {
          const { painting, bad } = opened;
          const empty = !painting.state && !painting.actions.some(({ kind }) => kind === 'begin');
          if (!empty) user.current.say('Bringing your painting back.', true);
          const start = performance.now();
          const steps = await engine.load(painting);
          if (left) return;
          const took = ((performance.now() - start) / 1000).toFixed(1);
          log.add(`painting back: ${painting.pieces.length} pieces, ${bad} bad, ${steps} steps painted again, ${took} s`);
          user.current.say(
            empty ? null : bad === 0 ? 'Your painting is back.' : `Your painting is back, but ${bad} of its ${bad + painting.pieces.length} squares were damaged.`,
          );
        }
        engineRef.current = engine;
        applySettings(engine, user.current.settings);
        engine.showWetMap(user.current.wetMap);
        observer.observe(canvas);
        lookBack();
        sheetReady.current?.(engine);
        sheetReady.current = null;
        disconnect = connectInput(canvas, engine, {
          sheet: page,
          brush: () => user.current.brush(),
          view: () => viewRef.current,
          onView: (view) => sheet.kind !== 'test' && show(engine, view),
          onPainting: (now) => {
            painting = now;
            if (now) {
              keeper?.byHand();
              strokes += 1;
              strokeTime = performance.now();
            }
            if (!now) {
              meter.current.pause();
              changed.current = performance.now();
            }
            lookBack();
          },
          onMoving: (now, hand) => {
            moving = now;
            if (now) moved.current.times += 1;
            else moveMeter.current.pause();
            if (hand) moved.current.hand += 1;
            lookBack();
          },
        });
      })
      .catch((error: unknown) => {
        if (left) return;
        log.add(`refused: ${error instanceof GraphicsProblem ? error.detail : String(error)}`);
        const wait = triesLeft.current.shift();
        if (error instanceof GraphicsProblem && wait !== undefined) {
          user.current.say('Waiting for the phone to lend its graphics. This can take ten seconds.', true);
          retry = setTimeout(() => setSheet(({ number, kind }) => ({ number: number + 1, kind })), wait);
          return;
        }
        user.current.say(null);
        setProblem({
          message: error instanceof Error ? error.message : 'The paper could not start.',
          detail: error instanceof GraphicsProblem ? error.detail : 'unexpected error',
        });
      });

    const watch = (time: number) => {
      if (painting) meter.current.frame(time);
      if (moving) moveMeter.current.frame(time);
      if (!painting && !moving && keeper?.busy && platform.isInFront()) copyMeter.current.frame(time);
      else copyMeter.current.pause();
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    const timer = setInterval(() => {
      if (!engineRef.current) return;
      lookBack();
      const { anyWet, secondsUntilDry } = engine.wetness();
      const wet = engine.history().working ? 'Painting it again' : anyWet ? `Wet, about ${Math.max(1, Math.ceil(secondsUntilDry))} s` : 'Dry';
      setStatus(`${wet}. ${keeper?.status() ?? 'Test'}.`);
      setUnsaved(keeper?.failing ?? false);
      if (
        keeper && changed.current && performance.now() - changed.current > stagePause &&
        !painting && !moving && platform.isInFront() && !engine.history().working
      ) {
        changed.current = 0;
        engine.exportImage({ longEdge: stageSize })
          .then((stage) => keeper.keepStage(stage))
          .then(() => keepPicture())
          .catch((error: unknown) => log.add(`no picture of the pause: ${String(error)}`));
      }
    }, 500);
    const diary = setInterval(() => {
      if (!engineRef.current || gone || !platform.isInFront()) return;
      const seconds = Math.round((performance.now() - started) / 1000);
      log.still(`${doing.current}, ${seconds} s, ${strokes} strokes, ${engine.wetness().anyWet ? 'wet' : 'dry'}, ${keeper?.progress() ?? 'not kept'}`);
    }, 2000);
    return () => {
      left = true;
      stopWaiting();
      stopFront();
      clearInterval(diary);
      clearTimeout(retry);
      cancelAnimationFrame(frame);
      clearInterval(timer);
      size.stop();
      observer.disconnect();
      disconnect();
      engineRef.current = null;
      engine.stop();
      void keeper?.close();
    };
  }, [sheet]);

  useEffect(() => {
    if (engineRef.current) applySettings(engineRef.current, settings);
  }, [settings]);

  useEffect(() => engineRef.current?.showWetMap(wetMap), [wetMap]);

  /** How it went since the page was opened, for reports. */
  const measured = () => {
    const { undo, redo, again, slowest } = undone.current;
    const now = engineRef.current?.history();
    const { x, y, zoom } = viewRef.current;
    const { times, hand } = moved.current;
    return {
      painting: meter.current.summary(),
      moving: moveMeter.current.summary(),
      copying: copyMeter.current.summary(),
      saving: keeperRef.current?.report() ?? [],
      undoing: [
        `${undo} times, redo ${redo} times, painted again ${again} times, slowest ${slowest} ms`,
        ...(now ? [`now ${now.back} back, ${now.forward} forward, ${now.ready} at hand, ${now.megabytes} MB`] : []),
      ].join('; '),
      view: `${Math.round(zoom * 100)}% at ${Math.round(x)}, ${Math.round(y)}; moved ${times} times, ${hand} of them by the hand with the Pencil`,
    };
  };

  /** The part of the sheet that is on the screen. */
  const seen = () => {
    const { clientWidth, clientHeight } = canvasRef.current!;
    const { x, y, zoom } = viewRef.current;
    return { x, y, width: clientWidth / zoom, height: clientHeight / zoom };
  };

  return {
    /** The key of the canvas: every sheet needs a new one. */
    number: sheet.number,
    canvasRef, engineRef, keeperRef, doing,
    paper, problem, status, history, shown,
    /** True while the phone refuses to store the painting. */
    unsaved,
    /** True until the first stroke. */
    empty,
    openSheet, startAgain, travel, dryNow, showAll, seen, keepPicture, measured,
  };
}
