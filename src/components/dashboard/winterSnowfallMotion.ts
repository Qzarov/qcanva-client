export interface SnowfallMode {
  home?: boolean;
  editor?: boolean;
  documentEdges?: boolean;
}

export interface SnowFlake {
  xPct: number;
  opacity: number;
  duration: number;
  delay: number;
  size: number;
  drift: number;
  isCrystal: boolean;
}

export const MOBILE_BREAKPOINT_PX = 640;
export const CRYSTAL_SPIN_PERIOD_SEC = 13;

export const SNOWFLAKE_PATHS = [
  'm10 20-1.25-2.5L6 18',
  'M10 4 8.75 6.5 6 6',
  'm14 20 1.25-2.5L18 18',
  'm14 4 1.25 2.5L18 6',
  'm17 21-3-6h-4',
  'm17 3-3 6 1.5 3',
  'M2 12h6.5L10 9',
  'm20 10-1.5 2 1.5 2',
  'M22 12h-6.5L14 15',
  'm4 10 1.5 2L4 14',
  'm7 21 3-6-1.5-3',
  'm7 3 3 6h4',
] as const;

export function getFlakeCount(mode: SnowfallMode, viewportWidth: number): number {
  const isMobile = viewportWidth > 0 && viewportWidth <= MOBILE_BREAKPOINT_PX;
  if (mode.editor) return isMobile ? 32 : 64;
  if (mode.home) return isMobile ? 42 : 84;
  return 42;
}

// Interleave left, right and centre tracks so the mobile subset keeps both margins snowy.
export function trackX(i: number, documentEdges?: boolean): number {
  if (!documentEdges) return (i * 37.3 + 2) % 100;
  const offset = 1 + ((Math.floor(i / 3) * 7.41) % 8);
  if (i % 3 === 0) return offset;
  if (i % 3 === 1) return 98 - offset;
  return 15 + ((i * 29.1) % 70);
}

export function buildFlakes(mode: SnowfallMode, viewportWidth: number): SnowFlake[] {
  const count = getFlakeCount(mode, viewportWidth);
  return Array.from({ length: count }, (_, i) => {
    const isCrystal = i % 7 === 0;
    return {
      xPct: trackX(i, mode.documentEdges),
      opacity: (mode.documentEdges ? 0.55 : 0.26) + ((i * 3) % 8) * 0.055,
      duration: (mode.editor ? 21 : mode.home ? 14 : 8) + ((i * 5) % 9),
      delay: -(i * 4.731 + 1),
      size: isCrystal
        ? mode.documentEdges
          ? 15
          : 12
        : (mode.documentEdges ? 2.2 : 1.5) + (i % 4) * 0.6,
      drift: (i % 2 ? -1 : 1) * (8 + (i % 13)),
      isCrystal,
    };
  });
}

export function flakePositionAtProgress(
  progress: number,
  width: number,
  height: number,
  xPct: number,
  drift: number,
): { x: number; y: number } {
  const baseX = (xPct / 100) * width;
  let dx: number;
  let y: number;

  if (progress <= 0.35) {
    const u = progress / 0.35;
    dx = drift * u;
    y = -14 + (0.35 * height + 14) * u;
  } else if (progress <= 0.75) {
    const u = (progress - 0.35) / 0.4;
    dx = drift * (1 - u);
    y = (0.35 + 0.4 * u) * height;
  } else {
    const u = (progress - 0.75) / 0.25;
    dx = drift * u;
    y = (0.75 + 0.25 * u) * height;
  }

  return { x: baseX + dx, y };
}

export function flakeStateAtTime(
  flake: SnowFlake,
  timeSec: number,
  width: number,
  height: number,
): { x: number; y: number; rotation: number } {
  const raw = (timeSec - flake.delay) / flake.duration;
  const progress = ((raw % 1) + 1) % 1;
  const pos = flakePositionAtProgress(progress, width, height, flake.xPct, flake.drift);
  const spinFrac = (((timeSec / CRYSTAL_SPIN_PERIOD_SEC) % 1) + 1) % 1;
  return {
    x: pos.x,
    y: pos.y,
    rotation: spinFrac * Math.PI * 2,
  };
}
