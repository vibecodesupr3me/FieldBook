// Home, the painting screen and the month are one page, so going from one to the other loads
// nothing anew.
import { useState } from 'react';
import { platform } from '../platform';
import { HomePage } from './home/HomePage';
import { MonthPage } from './month/MonthPage';
import { PaintPage } from './paint/PaintPage';
import { monthOf } from './pages';

const screens = ['home', 'paint', 'month'] as const;

interface Place {
  screen: (typeof screens)[number];
  /** On the painting screen: a new page, or the one on the desk. */
  start: 'last' | 'new';
  /** Where the arrow on the painting screen leads. */
  from: 'home' | 'month';
  month: number;
}

const key = 'field-book.screen';

export function App() {
  // The phone may close the app while the person is elsewhere. Then it opens where they were.
  const [place, setPlace] = useState<Place>(() => ({
    screen: screens.find((screen) => screen === platform.storage.read(key)) ?? 'home',
    start: 'last',
    from: 'home',
    month: monthOf(Date.now()),
  }));
  const { screen, start, from, month } = place;
  const go = (to: Partial<Place> & Pick<Place, 'screen'>) => {
    platform.storage.write(key, to.screen);
    setPlace({ ...place, ...to });
  };

  if (screen === 'paint') {
    return (
      <PaintPage
        start={start}
        back={from === 'month' ? 'All pages' : 'Home'}
        onBack={() => go({ screen: from })}
        onFinished={(started) => go({ screen: 'month', month: monthOf(started) })}
      />
    );
  }
  const paint = (what: Place['start']) => go({ screen: 'paint', start: what, from: screen });
  if (screen === 'month') {
    return (
      <MonthPage
        month={month}
        onMonth={(other) => go({ screen, month: other })}
        onBack={() => go({ screen: 'home' })}
        onPaint={paint}
      />
    );
  }
  return <HomePage onPaint={paint} onPages={() => go({ screen: 'month', month: monthOf(Date.now()) })} />;
}
