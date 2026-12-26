import type { FoldInfo, Platform, ScreenInfo } from '../types';
import { files } from './files';
import { probeGraphics } from './graphics';
import { keepPageTall } from './tallPage';

// Not in the standard type definitions yet.
type FoldNavigator = Navigator & { devicePosture?: EventTarget & { type: string } };
type FoldWindow = Window & { viewport?: { segments?: ArrayLike<DOMRectReadOnly> | null } };

function safeArea(): ScreenInfo['safeArea'] {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const area = {
    top: parseFloat(style.paddingTop) || 0,
    right: parseFloat(style.paddingRight) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
    left: parseFloat(style.paddingLeft) || 0,
  };
  probe.remove();
  return area;
}

function posture(): string | null {
  const direct = (navigator as FoldNavigator).devicePosture?.type;
  if (direct) return direct;
  if (matchMedia('(device-posture: folded)').matches) return 'folded';
  if (matchMedia('(device-posture: continuous)').matches) return 'continuous';
  return null;
}

function fold(): FoldInfo {
  const segments = (window as FoldWindow).viewport?.segments;
  return {
    posture: posture(),
    segments: segments
      ? Array.from(segments, ({ x, y, width, height }) => ({ x, y, width, height }))
      : null,
  };
}

export const webPlatform: Platform = {
  describe: () => navigator.userAgent,

  screen: () => ({
    viewport: { width: window.innerWidth, height: window.innerHeight },
    screen: { width: window.screen.width, height: window.screen.height },
    pixelRatio: window.devicePixelRatio,
    safeArea: safeArea(),
    orientation: window.screen.orientation?.type ?? 'unknown',
    installed: matchMedia('(display-mode: standalone)').matches,
  }),

  fold,

  onScreenChange(callback) {
    const targets: [EventTarget | undefined, string][] = [
      [window, 'resize'],
      [window.screen.orientation, 'change'],
      [(navigator as FoldNavigator).devicePosture, 'change'],
    ];
    for (const [target, event] of targets) target?.addEventListener(event, callback);
    return () => {
      for (const [target, event] of targets) target?.removeEventListener(event, callback);
    };
  },

  keepPageTall,

  isInFront: () => !document.hidden,

  onFrontChange(callback) {
    // Losing focus comes first when the person swipes away, so stop then already.
    // A touch also counts as being back, in case focus is never reported.
    let inFront = !document.hidden;
    const change = (now: boolean) => {
      if (now === inFront) return;
      inFront = now;
      callback(now);
    };
    const away = () => change(false);
    const back = () => change(!document.hidden);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('blur', away);
    window.addEventListener('focus', back);
    window.addEventListener('pointerdown', back, true);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('blur', away);
      window.removeEventListener('focus', back);
      window.removeEventListener('pointerdown', back, true);
    };
  },

  onLeave(leave, comeBack) {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) comeBack();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', shown);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', shown);
    };
  },

  probeGraphics,

  storage: {
    read(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    write(key, value) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
  },

  files,

  async share(file) {
    const data = { files: [file] };
    if (navigator.canShare?.(data)) {
      try {
        await navigator.share(data);
        return 'shared';
      } catch (error) {
        return (error as Error).name === 'AbortError' ? 'closed' : 'failed';
      }
    }
    // A computer puts it in the downloads.
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return 'shared';
  },

  async copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  },
};
