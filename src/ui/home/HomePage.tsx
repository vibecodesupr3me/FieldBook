// Screen 01: this week, the last painting, and a new page. Where everything goes is in home.css and
// design/phase-2/README.md.
import { useEffect, useState } from 'react';
import { platform } from '../../platform';
import { Icon } from '../Icon';
import { log } from '../log';
import { DayCard } from '../month/DayCard';
import { PagePicture } from '../month/PagePicture';
import { usePages } from '../month/usePages';
import { inWords, notOpened, putOnDesk, weekOf } from '../pages';
import { version } from '../settings';
import './home.css';

interface HomePageProps {
  /** `last` goes on with the page on the desk. */
  onPaint(start: 'last' | 'new'): void;
  onPages(): void;
}

export function HomePage({ onPaint, onPages }: HomePageProps) {
  const { pages, desk, unread } = usePages('home');
  const [now, setNow] = useState(() => Date.now());
  const [shown, setShown] = useState<string | null>(null); // all pages of this day
  const [problem, setProblem] = useState('');

  // The app can stay open until the next day.
  useEffect(() => platform.onFrontChange((inFront) => inFront && setNow(Date.now())), []);

  const open = async (id: string) => {
    try {
      if (id !== desk) await putOnDesk(platform.files, id);
    } catch (error) {
      log.add(`page not opened: ${String(error)}`);
      setProblem(notOpened);
      return;
    }
    onPaint('last');
  };

  // A sheet that nobody painted on is not among the pages. Neither is one that was thrown away.
  const last = pages?.find(({ id }) => id === desk) ?? pages?.[0];
  const today = new Date(now).toDateString();
  const week = weekOf(now).map((date) => ({
    date,
    name: `${date.getDate()} ${date.toLocaleDateString('en', { month: 'long' })}`,
    ofDay: (pages ?? []).filter(({ started }) => new Date(started).toDateString() === date.toDateString()),
  }));
  const card = week.find(({ name }) => name === shown);

  return (
    <>
      <main className="home" inert={card !== undefined}>
        <h1 className="hand">Field Book</h1>
        <div className="home-week">
          {week.map(({ date, name, ofDay }) => {
            const inside = (
              <>
                <span>
                  {date.toLocaleDateString('en', { weekday: 'narrow' })} {date.getDate()}
                </span>
                {ofDay[0] ? <PagePicture page={ofDay[0]} /> : <span className="home-empty" />}
              </>
            );
            const day = {
              className: 'home-day',
              'aria-current': date.toDateString() === today ? ('date' as const) : undefined,
            };
            return ofDay[0] ? (
              <button
                key={name}
                {...day}
                aria-label={inWords(name, ofDay)}
                onClick={() => (ofDay.length > 1 ? setShown(name) : open(ofDay[0]!.id))}
              >
                {inside}
              </button>
            ) : (
              <div key={name} {...day}>
                {inside}
              </div>
            );
          })}
          <button className="home-all" aria-label="All pages" onClick={onPages}>
            <span>All pages</span>
            <span className="home-book">
              <Icon name="book" />
            </span>
          </button>
        </div>
        <section className="home-last">
          {last && (
            <button onClick={() => open(last.id)}>
              <PagePicture page={last} large />
              <span>Keep painting</span>
            </button>
          )}
          {pages?.length === 0 && <p>Your last painting will be here.</p>}
          {(unread || problem) && <p role="alert">{unread || problem}</p>}
        </section>
        <footer>
          <button className="pill main" onClick={() => onPaint('new')}>
            Just paint
          </button>
          <a href={`${import.meta.env.BASE_URL}lab/`}>Paint lab</a>
          <p>{version}</p>
        </footer>
      </main>
      {card && (
        <DayCard
          day={card.name}
          pages={card.ofDay}
          back="Back to Home"
          problem={problem}
          inert={false}
          onClose={() => setShown(null)}
          onOpen={open}
        />
      )}
    </>
  );
}
