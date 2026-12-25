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
import { allStored, throwAway } from '../keeper';
import { log } from '../log';
import { listPages, monthOf, onDesk, putOnDesk, readPicture, type PageCard } from '../pages';
import { swatch } from '../swatches';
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

const inWords = (count: number) => (count === 1 ? '1 page' : `${count} pages`);

/** The paints with the most strokes. */
function usedMost(pages: PageCard[]) {
  const strokes = (id: string) => pages.reduce((sum, { used }) => sum + (used[id] ?? 0), 0);
  return paints
    .map((paint) => ({ ...paint, strokes: strokes(paint.id) }))
    .filter((paint) => paint.strokes > 0)
    .sort((a, b) => b.strokes - a.strokes)
    .slice(0, mostColors);
}

function PagePicture({ id }: { id: string }) {
  const [address, setAddress] = useState('');
  useEffect(() => {
    let left = false;
    let made = '';
    readPicture(files, id).then(
      (picture) => {
        if (left || !picture) return;
        made = URL.createObjectURL(picture);
        setAddress(made);
      },
      () => {}, // then it stays bare paper
    );
    return () => {
      left = true;
      URL.revokeObjectURL(made);
    };
  }, [id]);
  return <span className="month-picture">{address && <img src={address} alt="" draggable={false} />}</span>;
}

export function MonthPage({ month, onMonth, onBack, onPaint }: MonthPageProps) {
  /** Null until they are read. */
  const [pages, setPages] = useState<PageCard[] | null>(null);
  const [desk, setDesk] = useState<string | null>(null);
  const [day, setDay] = useState<number | null>(null); // all pages of this day are shown
  /** The pages that are ticked to be thrown away. Null while the person is not choosing. */
  const [ticked, setTicked] = useState<readonly string[] | null>(null);
  /** Hidden, and gone for good once the person leaves. */
  const [away, setAway] = useState<readonly string[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState('');
  const deskRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let left = false;
    const read = async () => {
      const start = performance.now();
      try {
        await allStored(files);
        const [all, last, used] = await Promise.all([listPages(files), onDesk(files), files.used()]);
        if (left) return;
        log.add(`month: ${all.length} pages in ${Math.round(performance.now() - start)} ms, ${used === null ? 'unknown' : Math.round(used / 1e6)} MB stored`);
        setPages(all);
        setDesk(last);
      } catch (error) {
        log.add(`month: ${String(error)}`);
        if (!left) setProblem('The phone could not read your pages. Nothing was deleted. Close Field Book fully and open it again.');
      }
    };
    void read();
    // It can come back as it was, after pages were painted in the lab.
    const stop = platform.onLeave(() => {}, () => void read());
    return () => {
      left = true;
      stop();
    };
  }, []);

  // The page that was painted last is in sight.
  useEffect(() => void deskRef.current?.scrollIntoView({ block: 'nearest' }), [pages, desk, month]);

  const leave = async (go: () => void) => {
    if (away.length > 0) {
      setLeaving(true); // from now on, "Bring back" would come too late
      try {
        await throwAway(files, away);
        log.add(`${inWords(away.length)} thrown away`);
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
      setProblem('The phone could not open this page. It may be full. Nothing was deleted.');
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
              aria-label={`${number} ${name}, ${others.length > 0 ? `${others.length + 1} pages` : newest!.name || 'no name'}`}
              aria-pressed={ticked ? ticked.includes(newest!.id) : undefined}
              onClick={() => (ticked ? tick(newest!.id) : others.length > 0 ? setDay(number) : open(newest!.id))}
            >
              <PagePicture id={newest!.id} />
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
              Throw away{ticked.length > 0 && ` ${inWords(ticked.length)}`}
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
          <p role="status">{inWords(away.length)} thrown away</p>
          <button onClick={() => setAway([])}>Bring back</button>
        </aside>
      )}
      {ofDay && (
        <main className="day" inert={leaving} onClick={({ target, currentTarget }) => target === currentTarget && setDay(null)}>
          <section>
            <header>
              <button className="month-back" aria-label="Back to the month" onClick={() => setDay(null)}>
                <Icon name="back" />
              </button>
              <h1 className="hand">
                {day} {name}
              </h1>
            </header>
            <div className="day-pages">
              {ofDay.map((page) => (
                <button key={page.id} className="month-page" aria-label={page.name || 'no name'} onClick={() => open(page.id)}>
                  <PagePicture id={page.id} />
                  <span className="month-name">{page.name}</span>
                </button>
              ))}
            </div>
            {problem && <p role="alert">{problem}</p>}
          </section>
        </main>
      )}
    </>
  );
}
