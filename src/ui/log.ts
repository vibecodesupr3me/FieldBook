import { platform } from '../platform';
import { Diary } from './diary';

/** One for all screens, or each would write over the lines of the others. */
export const log = new Diary(platform.storage);
