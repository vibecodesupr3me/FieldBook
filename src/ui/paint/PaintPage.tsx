// Screens 06 and 07: painting on the closed phone, the open one, and the open one upright.
// Where everything goes is in paint.css and design/phase-2/README.md.
import { useEffect, useRef, useState } from 'react';
import { platform } from '../../platform';
import { Diary } from '../diary';
import type { FrameSummary } from '../frameMeter';
import { Icon } from '../Icon';
import { loadedBrush, startSettings, version } from '../settings';
import { swatch } from '../swatches';
import { useSheet } from '../useSheet';
import { firstPaints, readDesk, tools, writeDesk } from './desk';
import './paint.css';

const log = new Diary(platform.storage);
/** Milliseconds a message stays, unless it is waiting for something. */
const messageTime = 4000;
/** Narrower than this is the closed phone. The same number is in paint.css. */
const openWidth = 560;

const isOpen = () => platform.screen().viewport.width >= openWidth;
const speed = (summary: FrameSummary | null) =>
  summary ? `${summary.perSecond} frames/s, slowest ${summary.slowest} ms, ${summary.frames} frames` : 'not measured';

export function PaintPage({ onHome }: { onHome(): void }) {
  const [desk, setDesk] = useState(() => readDesk(platform.storage));
  const [wetMap, setWetMap] = useState(false);
  const [open, setOpen] = useState(isOpen);
  const [hidden, setHidden] = useState(false);
  const [message, setMessage] = useState<{ text: string; waiting: boolean } | null>(null);
  const { paintId, tool } = desk;
  const { number, canvasRef, problem, history, unsaved, startAgain, travel, measured } = useSheet({
    log,
    settings: startSettings,
    // The closed phone has no button for it, so there it could not be switched off.
    wetMap: wetMap && open,
    brush: () => loadedBrush(tool, paintId, startSettings),
    say: (text, waiting = false) => setMessage(text === null ? null : { text, waiting }),
    awaitsTap: () => hidden,
    onTap: () => setHidden(false),
  });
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

  /** The lab's report has the diary in it, so what was measured here goes there. */
  const leave = () => {
    const { painting, moving, copying, saving, undoing } = report.current();
    log.add(`painting screen left; painting ${speed(painting)}; moving ${speed(moving)}; copying ${speed(copying)}`);
    for (const line of saving) log.add(`  saving: ${line}`);
    log.add(`  undo: ${undoing}`);
    onHome();
  };

  const hide = () => {
    setHidden(true);
    setMessage({ text: 'Tap with a finger to bring the tools back.', waiting: false });
  };

  const text = unsaved ? 'Your last strokes are not saved. The phone may be full.' : message?.text;

  return (
    <main className="paint">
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
          <button className="pill light" onClick={leave}>
            Home
          </button>
          <small>
            {version}. {problem.detail}.
          </small>
        </div>
      ) : (
        !hidden && (
          <>
            <button className="paint-round paint-back" aria-label="Home" onClick={leave}>
              <Icon name="back" />
            </button>
            <div className="paint-tray" role="group" aria-label="Paints">
              {firstPaints.map(({ id, name }) => (
                <button
                  key={id}
                  className="paint-dab"
                  aria-label={name}
                  aria-pressed={tool === 'brush' && paintId === id}
                  onClick={() => setDesk({ paintId: id, tool: 'brush' })}
                >
                  <img src={swatch(id)} alt="" draggable={false} />
                </button>
              ))}
            </div>
            <div className="paint-top">
              <button className="paint-round" aria-label="Hide the tools" onClick={hide}>
                <Icon name="eye" />
              </button>
              <button
                className="paint-round"
                aria-label="Undo"
                disabled={history.back === 0}
                onClick={() => travel('undo')}
              >
                <Icon name="undo" />
              </button>
              <button
                className="paint-round"
                aria-label="Redo"
                disabled={history.forward === 0}
                onClick={() => travel('redo')}
              >
                <Icon name="redo" />
              </button>
            </div>
            <div className="paint-tools" role="group" aria-label="Tools">
              {tools.map(([kind, name]) => (
                <button key={kind} aria-pressed={tool === kind} onClick={() => setDesk({ paintId, tool: kind })}>
                  {name}
                </button>
              ))}
            </div>
            {open && (
              <button className="paint-wet" aria-pressed={wetMap} onClick={() => setWetMap(!wetMap)}>
                Wet map
              </button>
            )}
          </>
        )
      )}
      {text && !problem && (
        <p key={text} className="paint-message" role="status">
          {text}
        </p>
      )}
    </main>
  );
}
