import type { Platform } from './types';
import { webPlatform } from './web/webPlatform';

export type * from './types';
export const platform: Platform = webPlatform;
