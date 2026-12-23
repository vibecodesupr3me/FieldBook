// Everything the app needs from the device. The interface uses only these
// types, so an iOS version can supply its own implementation.

export interface Size {
  width: number;
  height: number;
}

export interface ScreenInfo {
  viewport: Size;
  screen: Size;
  pixelRatio: number;
  safeArea: { top: number; right: number; bottom: number; left: number };
  orientation: string;
  /** True when opened from the Home Screen icon, without browser bars. */
  installed: boolean;
}

export interface FoldInfo {
  /** 'continuous' or 'folded'; null when the browser cannot say. */
  posture: string | null;
  /** The parts of the screen on each side of the fold; null when unsupported. */
  segments: { x: number; y: number; width: number; height: number }[] | null;
}

export interface GraphicsInfo {
  webgl2: boolean;
  renderer: string;
  maxTextureSize: number;
  maxDrawBuffers: number;
  /** Whether the graphics chip can draw into each kind of texture. */
  canDrawTo: { rgba16f: boolean; rgba32f: boolean; rg16f: boolean; r16f: boolean };
  floatFiltering: boolean;
  floatBlending: boolean;
}

export interface GraphicsProbe {
  info: GraphicsInfo;
  /** How often the browser has thrown away graphics memory since the page opened. */
  timesLost(): number;
}

export interface Platform {
  describe(): string;
  screen(): ScreenInfo;
  fold(): FoldInfo;
  /** Calls back when the size, rotation or fold changes. Returns a stop function. */
  onScreenChange(callback: () => void): () => void;
  /** Whether the app is in front, so it may use the graphics. */
  isInFront(): boolean;
  /** Tells when the app goes to the background and comes back. Returns a stop function. */
  onFrontChange(callback: (inFront: boolean) => void): () => void;
  /**
   * The person went to another page, and came back to this one still in memory.
   * Closing the app does not count. Returns a stop function.
   */
  onLeave(leave: () => void, comeBack: () => void): () => void;
  probeGraphics(): GraphicsProbe;
  storage: {
    read(key: string): string | null;
    write(key: string, value: string): boolean;
  };
  /** Loads the page again, with a clean slate. */
  reload(): void;
  /** Keeps the screen from going dark while the page is open, if the phone allows it. */
  keepAwake(): Promise<void>;
  /** Resolves to false when the browser refuses. */
  copyText(text: string): Promise<boolean>;
}
