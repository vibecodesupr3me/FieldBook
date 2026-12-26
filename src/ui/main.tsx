import { createRoot } from 'react-dom/client';
import './styles.css';
import { platform } from '../platform';
import { App } from './App';
import { log } from './log';

platform.keepPageTall((what) => log.add(what));
createRoot(document.getElementById('root')!).render(<App />);
