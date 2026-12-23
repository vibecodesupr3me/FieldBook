import { createRoot } from 'react-dom/client';
import '../styles.css';
import '../lab/lab.css';
import { FinderPage } from './FinderPage';

createRoot(document.getElementById('root')!).render(<FinderPage />);
