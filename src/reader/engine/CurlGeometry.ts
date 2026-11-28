export type TurnDirection = 'next' | 'prev';

export interface StripLighting {
  index: number;
  lit: number;
  a1: number;
  a2: number;
  frontVisible: boolean;
}

export interface CurlFrameState {
  dir: TurnDirection;
  t: number;
  thetaRad: number;
  betaRad: number;
  ttDeg: number;
  tdDeg: number;
  shade: number;
  strips: StripLighting[];
}

export interface CurlGeometryConfig {
  stripCount?: number;
  peakCurlRad?: number;
  maxShadeAlpha?: number;
}

export const DEFAULT_STRIP_COUNT = 18;
export const DEFAULT_PEAK_CURL_RAD = 0.60;
export const DEFAULT_MAX_SHADE_ALPHA = 0.62;

/**
 * Pure, DOM-independent mathematical model for the N-strip curved page curl.
 * Supports both forward ('next': right-to-left) and backward ('prev': left-to-right)
 * directions symmetrically from a single unified calculation.
 */
export class CurlGeometry {
  public static clampProgress(t: number): number {
    if (!Number.isFinite(t)) return 0;
    return Math.max(0, Math.min(1, t));
  }

  public static createFrameBuffer(stripCount: number = DEFAULT_STRIP_COUNT): CurlFrameState {
    const count = Math.max(4, stripCount);
    const strips: StripLighting[] = new Array(count);
    for (let i = 0; i < count; i++) {
      strips[i] = { index: i, lit: 1, a1: 0, a2: 0, frontVisible: true };
    }
    return {
      dir: 'next',
      t: 0,
      thetaRad: 0,
      betaRad: 0,
      ttDeg: 0,
      tdDeg: 0,
      shade: 0,
      strips,
    };
  }

  public static computeFrameInto(
    dir: TurnDirection,
    rawT: number,
    out: CurlFrameState,
    config: CurlGeometryConfig = {}
  ): CurlFrameState {
    const stripCount = out.strips.length;
    const peakCurlRad = config.peakCurlRad ?? DEFAULT_PEAK_CURL_RAD;
    const maxShadeAlpha = config.maxShadeAlpha ?? DEFAULT_MAX_SHADE_ALPHA;

    const t = this.clampProgress(rawT);
    const thetaRad = Math.PI * t;
    const betaRad = peakCurlRad * Math.sin(Math.PI * t);
    const radToDeg = 180 / Math.PI;

    const ttRad = thetaRad + betaRad;
    const tdRad = (2 * betaRad) / stripCount;

    out.dir = dir;
    out.t = t;
    out.thetaRad = thetaRad;
    out.betaRad = betaRad;
    out.ttDeg = ttRad * radToDeg;
    out.tdDeg = tdRad * radToDeg;
    out.shade = Math.sin(Math.PI * t);

    for (let i = 0; i < stripCount; i++) {
      const angleNear = ttRad - i * tdRad;
      const angleFar = ttRad - (i + 1) * tdRad;
      const l1 = Math.abs(Math.cos(angleNear));
      const l2 = Math.abs(Math.cos(angleFar));
      const s = out.strips[i];
      s.lit = l1;
      s.a1 = (1 - l1) * maxShadeAlpha;
      s.a2 = (1 - l2) * maxShadeAlpha;
      s.frontVisible = angleNear < Math.PI / 2;
    }

    return out;
  }

  public static computeFrame(
    dir: TurnDirection,
    rawT: number,
    config: CurlGeometryConfig = {}
  ): CurlFrameState {
    const stripCount = Math.max(4, config.stripCount ?? DEFAULT_STRIP_COUNT);
    return this.computeFrameInto(dir, rawT, this.createFrameBuffer(stripCount), config);
  }
}
