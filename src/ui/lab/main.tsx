import { createRoot } from 'react-dom/client';
import { platform } from '../../platform';
import { log } from '../log';
import '../styles.css';
import './lab.css';
import { LabPage } from './LabPage';

platform.keepPageTall((what) => log.add(what));
createRoot(document.getElementById('root')!).render(<LabPage />);
