import { createRoot } from 'react-dom/client';
import '../styles.css';
import './lab.css';
import { LabPage } from './LabPage';

createRoot(document.getElementById('root')!).render(<LabPage />);
