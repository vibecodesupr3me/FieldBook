// Screen 15: the pages of a month, by the day they were started. Days without one are skipped.
// Where everything goes is in month.css and design/phase-2/README.md.
//
// Pages are thrown away in two steps. First they are only hidden, and nothing of it is stored, so
// they are back when the person changes their mind, or when the phone closes the app. They are gone
// for good when the person leaves this screen.
import { useEffect, useRef, useState } from 'react';
import { paints } from '../../engine';
import { platform } from '../../platform';
import { Icon } from '../Icon';
import { throwAway } from '../keeper';
import { log } from '../log';
import { inWords, monthOf, notOpened, putOnDesk, type PageCard } from '../pages';
import { swatch } from '../swatches';
import { DayCard } from './DayCard';
import { PagePicture } from './PagePicture';
import { usePages } from './usePages';
import './month.css';

interface MonthPageProps {
  /** From `monthOf`. */
  month: number;
  onMonth(month: number): void;
  onBack(): void;
  /** `last` is the page that was tapped: it lies on the desk by then. */
  onPaint(start: 'last' | 'new'): void;
}

const { files } = platform;
/** How many paints are listed. */
const mostColors = 4;

/** The pages of each day, the newest first, in the order of the days. */
function byDay(pages: PageCard[]): [day: number, pages: PageCard[]][] {
  const days = new Map<number, PageCard[]>();
  for (const page of pages) {
    const day = new Date(page.started).getDate();
    days.set(day, [...(days.get(day) ?? []), page]);
  }
  return [...days].sort(([a], [b]) => a - b);
}

const counted = (count: number) => (count === 1 ? '1 page' : `${count} pages`);

/** The paints with the most strokes. */
function usedMost(pages: PageCard[]) {
  const strokes = (id: string) => pages.reduce((sum, { used }) => sum + (used[id] ?? 0), 0);
  return paints
    .map((paint) => ({ ...paint, strokes: strokes(paint.id) }))
    .filter((paint) => paint.strokes > 0)
    .sort((a, b) => b.strokes - a.strokes)
    .slice(0, mostColors);
}

export function MonthPage({ month, onMonth, onBack, onPaint }: MonthPageProps) {
  const { pages, desk, unread } = usePages('month');
  const [day, setDay] = useState<number | null>(null); // all pages of this day are shown
  /** The pages that are ticked to be thrown away. Null while the person is not choosing. */
  const [ticked, setTicked] = useState<readonly string[] | null>(null);
  /** Hidden, and gone for good once the person leaves. */
  const [away, setAway] = useState<readonly string[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [unopened, setUnopened] = useState('');
  const problem = unopened || unread;
  const deskRef = useRef<HTMLButtonElement>(null);

  // The page that was painted last is in sight.
  useEffect(() => void deskRef.current?.scrollIntoView({ block: 'nearest' }), [pages, desk, month]);

  const leave = async (go: () => void) => {
    if (away.length > 0) {
      setLeaving(true); // from now on, "Bring back" would come too late
      try {
        await throwAway(files, away);
        log.add(`${counted(away.length)} thrown away`);
      } catch (error) {
        log.add(`nothing thrown away: ${String(error)}`); // then they are all in the month again
      }
    }
    go();
  };

  const open = async (id: string) => {
    setLeaving(true);
    try {
      await putOnDesk(files, id);
    } catch (error) {
      log.add(`page not opened: ${String(error)}`);
      setUnopened(notOpened);
      setLeaving(false);
      return;
    }
    await leave(() => onPaint('last'));
  };

  const tick = (id: string) =>
    setTicked((now) => now && (now.includes(id) ? now.filter((other) => other !== id) : [...now, id]));

  const kept = (pages ?? []).filter(({ id }) => !away.includes(id));
  const months = [...new Set([...kept.map(({ started }) => monthOf(started)), monthOf(Date.now())])];
  const before = Math.max(...months.filter((other) => other < month));
  const after = Math.min(...months.filter((other) => other > month));
  const first = new Date(Math.floor(month / 12), month % 12);
  const name = first.toLocaleDateString('en', { month: 'long' });
  const year = first.getFullYear();
  const shown = kept.filter(({ started }) => monthOf(started) === month);
  const days = byDay(shown);
  // While choosing, every page has a place of its own, so that none goes unseen.
  const tiles = ticked ? days.flatMap(([number, all]) => all.map((page): (typeof days)[number] => [number, [page]])) : days;
  const most = usedMost(shown);
  const ofDay = days.find(([each]) => each === day)?.[1];

  return (
    <>
      <main
        className={['month', ticked && 'choosing', !ticked && away.length > 0 && 'telling'].filter(Boolean).join(' ')}
        inert={ofDay !== undefined || leaving}
      >
        <header className="month-head">
          <button
            className="month-back"
            aria-label={ticked ? 'Back to the month' : 'Home'}
            onClick={() => (ticked ? setTicked(null) : leave(onBack))}
          >
            <Icon name="back" />
          </button>
          {ticked ? (
            <div className="month-ask">
              <h1 className="hand">Throw away</h1>
              <p>Tap the pages you do not want.</p>
            </div>
          ) : (
            <>
              <h1 className="hand">
                {name}
                {year !== new Date().getFullYear() && <small> {year}</small>}
              </h1>
              <div className="month-turn">
                <button aria-label="The month before" disabled={!Number.isFinite(before)} onClick={() => onMonth(before)}>
                  <Icon name="back" />
                </button>
                <button aria-label="The month after" disabled={!Number.isFinite(after)} onClick={() => onMonth(after)}>
                  <Icon name="next" />
                </button>
              </div>
            </>
          )}
        </header>
        <div className="month-pages">
          {problem && <p role="alert">{problem}</p>}
          {pages && shown.length === 0 && <p>No pages in {name} yet.</p>}
          {tiles.map(([number, [newest, ...others]]) => (
            <button
              key={newest!.id}
              ref={[newest!, ...others].some(({ id }) => id === desk) ? deskRef : null}
              className="month-page"
              aria-label={inWords(`${number} ${name}`, [newest!, ...others])}
              aria-pressed={ticked ? ticked.includes(newest!.id) : undefined}
              onClick={() => (ticked ? tick(newest!.id) : others.length > 0 ? setDay(number) : open(newest!.id))}
            >
              <PagePicture page={newest!} />
              {ticked && <span className="month-tick">{ticked.includes(newest!.id) && <Icon name="tick" size={17} />}</span>}
              {others.length > 0 && <span className="month-count">{others.length + 1}</span>}
              <span className="month-name">
                {number}&ensp;{newest!.name}
              </span>
            </button>
          ))}
        </div>
        {most.length > 0 && !ticked && (
          <section className="month-colors">
            <h2>Colors you used most</h2>
            {most.map(({ id, name: paint, color, strokes }) => (
              <div key={id} className="month-color">
                <img src={swatch(id)} alt="" draggable={false} />
                <span>{paint}</span>
                <span style={{ width: `${(strokes / most[0]!.strokes) * 100}%`, background: `rgb(${color.join()})` }} />
              </div>
            ))}
          </section>
        )}
        <div className="month-new">
          {ticked ? (
            <button
              className="pill main"
              disabled={ticked.length === 0}
              onClick={() => {
                setAway([...away, ...ticked]);
                setTicked(null);
              }}
            >
              Throw away{ticked.length > 0 && ` ${counted(ticked.length)}`}
            </button>
          ) : (
            <>
              <button className="pill main" onClick={() => leave(() => onPaint('new'))}>
                New page
              </button>
              {shown.length > 0 && (
                <button className="month-bin" aria-label="Throw pages away" onClick={() => setTicked([])}>
                  <Icon name="bin" />
                </button>
              )}
            </>
          )}
        </div>
      </main>
      {away.length > 0 && !ticked && (
        <aside className="month-away" inert={ofDay !== undefined || leaving}>
          <p role="status">{counted(away.length)} thrown away</p>
          <button onClick={() => setAway([])}>Bring back</button>
        </aside>
      )}
      {ofDay && (
        <DayCard
          day={`${day} ${name}`}
          pages={ofDay}
          back="Back to the month"
          problem={problem}
          inert={leaving}
          onClose={() => setDay(null)}
          onOpen={open}
        />
      )}
    </>
  );
}
