// Home and the painting screen are one page, so going from one to the other loads nothing anew.
import { useState } from 'react';
import { platform } from '../platform';
import { HomePage } from './home/HomePage';
import { PaintPage } from './paint/PaintPage';

type Screen = 'home' | 'paint';

const key = 'field-book.screen';

export function App() {
  // The phone may close the app while the person is elsewhere. Then it opens where they were.
  const [screen, setScreen] = useState<Screen>(() => (platform.storage.read(key) === 'paint' ? 'paint' : 'home'));
  const go = (to: Screen) => {
    platform.storage.write(key, to);
    setScreen(to);
  };
  return screen === 'paint' ? <PaintPage onHome={() => go('home')} /> : <HomePage onPaint={() => go('paint')} />;
}
