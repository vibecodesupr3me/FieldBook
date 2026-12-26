// Screens 06 and 07: painting on the closed phone, the open one, and the open one upright.
// Where everything goes is in paint.css and design/phase-2/README.md.
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { paints } from '../../engine';
import { platform } from '../../platform';
import type { FrameSummary } from '../frameMeter';
import { Icon } from '../Icon';
import { log } from '../log';
import { loadedBrush, startSettings, version } from '../settings';
import { swatch } from '../swatches';
import { useSheet } from '../useSheet';
import { mostPaints, readDesk, tools, withPaint, writeDesk } from './desk';
import { FinishCard } from './FinishCard';
import { PaintBox } from './PaintBox';
import './paint.css';

/** Milliseconds a message stays, unless it is waiting for something. */
const messageTime = 4000;
/** The longest that leaving waits for the pictures for the month and Home, in milliseconds. */
const pictureTime = 2000;
/** Narrower than this is the closed phone. The same number is in paint.css. */
const openWidth = 560;

const isOpen = () => platform.screen().viewport.width >= openWidth;
const speed = (summary: FrameSummary | null) =>
  summary ? `${summary.perSecond} frames/s, slowest ${summary.slowest} ms, ${summary.frames} frames` : 'not measured';

interface PaintPageProps {
  /** `last` is the page on the desk. */
  start: 'last' | 'new';
  /** Where the arrow leads, for people who cannot see it. */
  back: string;
  onBack(): void;
  /** Hears when the page was started, so the month can show it. */
  onFinished(started: number): void;
}

export function PaintPage({ start, back, onBack, onFinished }: PaintPageProps) {
  const [desk, setDesk] = useState(() => readDesk(platform.storage));
  const [wetMap, setWetMap] = useState(false);
  const [open, setOpen] = useState(isOpen);
  const [bare, setBare] = useState(false); // only the paper, and a faint eye
  const [choosing, setChoosing] = useState(false); // in the paint box
  const [finishing, setFinishing] = useState(false); // asked for the name
  const [leaving, setLeaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; waiting: boolean } | null>(null);
  const { tray, paintId, tool } = desk;
  const {
    number, canvasRef, keeperRef, problem, history, unsaved, empty, startAgain, travel, keepPicture, measured,
  } = useSheet(
    {
      log,
      settings: startSettings,
      // The closed phone has no button for it, so there it could not be switched off.
      wetMap: wetMap && open,
      brush: () => loadedBrush(tool, paintId, startSettings),
      say: (text, waiting = false) => setMessage(text === null ? null : { text, waiting }),
    },
    start,
  );
  const report = useRef(measured);
  report.current = measured;

  useEffect(() => {
    log.add(`painting screen, ${version}`);
    return platform.onScreenChange(() => setOpen(isOpen()));
  }, []);
  useEffect(() => void writeDesk(platform.storage, desk), [desk]);
  useEffect(() => {
    if (!message || message.waiting) return;
    const timer = setTimeout(() => setMessage(null), messageTime);
    return () => clearTimeout(timer);
  }, [message]);

  const leave = async (go: () => void) => {
    setLeaving(true);
    const start = performance.now();
    // The month and Home show the page as it is now. Without a picture they show the one before.
    const tooLong = new Promise((resolve) => setTimeout(resolve, pictureTime));
    await Promise.race([keepPicture(true), tooLong]).catch((error: unknown) => log.add(`no picture for the month: ${String(error)}`));
    // The lab's report has the diary in it, so what was measured here goes there.
    const { painting, moving, copying, saving, undoing } = report.current();
    log.add(`painting screen left after ${Math.round(performance.now() - start)} ms; painting ${speed(painting)}; moving ${speed(moving)}; copying ${speed(copying)}`);
    for (const line of saving) log.add(`  saving: ${line}`);
    log.add(`  undo: ${undoing}`);
    go();
  };

  /** Fails when the phone cannot store the name. */
  const finish = async (name: string) => {
    const keeper = keeperRef.current!;
    await keeper.rename(name);
    await leave(() => onFinished(keeper.started));
  };

  const full = tray.length === mostPaints;
  const text = unsaved ? 'Your last strokes are not saved. The phone may be full.' : message?.text;

  // At once, because iOS opens the keyboard only for what happens within the tap.
  const askName = () => flushSync(() => setFinishing(true));
  const finishButton = (
    <button className="pill main paint-finish" disabled={empty} onClick={askName}>
      Finish
    </button>
  );
  const look = finishing ? 'paint finishing' : bare ? 'paint bare' : 'paint';

  return (
    <>
      <main className={look} inert={(choosing || finishing || leaving) && !problem}>
        <canvas key={number} ref={canvasRef} aria-label="Paper" />
        {problem ? (
          <div className="card paint-problem" role="alert">
            <p>{problem.message}</p>
            <button className="pill main" onClick={startAgain}>
              Bring my painting back
            </button>
            <p>
              Your painting is stored on the phone. If this does not help, close Field Book and Safari fully in
              the app switcher and open Field Book again.
            </p>
            <button className="pill light" onClick={() => leave(onBack)}>
              {back}
            </button>
            <small>
              {version}. {problem.detail}.
            </small>
          </div>
        ) : (
          <>
            <button className="paint-round paint-back" aria-label={back} onClick={() => leave(onBack)}>
              <Icon name="back" />
            </button>
            <div className={tray.length > 7 ? 'paint-tray many' : 'paint-tray'} role="group" aria-label="Paints">
              {tray.map((id) => (
                <button
                  key={id}
                  className="paint-dab"
                  aria-label={paints.find((paint) => paint.id === id)!.name}
                  aria-pressed={tool === 'brush' && paintId === id}
                  onClick={() => setDesk({ ...desk, paintId: id, tool: 'brush' })}
                >
                  <img src={swatch(id)} alt="" draggable={false} />
                </button>
              ))}
              {/* With nine there is nothing to add, but the box is still the place to swap one. */}
              <button className="paint-more" aria-label={full ? 'Swap a paint' : 'Add a paint'} onClick={() => setChoosing(true)}>
                <Icon name={full ? 'swap' : 'plus'} />
              </button>
            </div>
            <div className="paint-top">
              <button
                className="paint-round paint-eye"
                aria-label={bare ? 'Show the tools' : 'Hide the tools'}
                onClick={() => setBare(!bare)}
              >
                <Icon name="eye" />
              </button>
              <button className="paint-round" aria-label="Undo" disabled={history.back === 0} onClick={() => travel('undo')}>
                <Icon name="undo" />
              </button>
              <button className="paint-round" aria-label="Redo" disabled={history.forward === 0} onClick={() => travel('redo')}>
                <Icon name="redo" />
              </button>
              {!open && finishButton}
            </div>
            <div className="paint-tools" role="group" aria-label="Tools">
              {tools.map(([kind, name]) => (
                <button key={kind} aria-pressed={tool === kind} onClick={() => setDesk({ ...desk, tool: kind })}>
                  {name}
                </button>
              ))}
            </div>
            {open && (
              <div className="paint-low">
                <button className="paint-wet" aria-pressed={wetMap} onClick={() => setWetMap(!wetMap)}>
                  Wet map
                </button>
                {finishButton}
              </div>
            )}
          </>
        )}
        {text && !problem && (
          <p key={text} className="paint-message" role="status">
            {text}
          </p>
        )}
      </main>
      {choosing && !problem && (
        <PaintBox tray={tray} onPaint={(id) => setDesk((now) => withPaint(now, id))} onDone={() => setChoosing(false)} />
      )}
      {finishing && !problem && (
        <FinishCard
          name={keeperRef.current?.about.name ?? ''}
          ready={!empty}
          onSave={finish} onClose={() => setFinishing(false)} />
      )}
    </>
  );
}
