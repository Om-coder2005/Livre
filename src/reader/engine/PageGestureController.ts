import { TurnDirection } from './CurlGeometry';

export interface GestureThresholds {
  commitProgress?: number;
  commitVelocity?: number;
  tapMaxDistancePx?: number;
  dragSpanRatio?: number;
}

export interface DragSession {
  pointerId: number;
  dir: TurnDirection;
  startX: number;
  bookWidth: number;
  currentT: number;
  maxMovedPx: number;
  velocity: number;
  lastTimeMs: number;
}

export interface DragEndDecision {
  action: 'commit' | 'cancel';
  isTap: boolean;
  finalT: number;
  velocity: number;
}

const DEFAULT_COMMIT_PROGRESS = 0.42;
const DEFAULT_COMMIT_VELOCITY = 1.1;
const DEFAULT_TAP_MAX_PX = 6;
const DEFAULT_DRAG_SPAN_RATIO = 0.62;

/**
 * Pure pointer-drag math & gesture decision controller.
 * Separates pointer tracking, velocity calculation, and commit/cancel thresholds
 * from DOM event wiring.
 */
export class PageGestureController {
  private readonly commitProgress: number;
  private readonly commitVelocity: number;
  private readonly tapMaxDistancePx: number;
  private readonly dragSpanRatio: number;
  private session: DragSession | null = null;

  constructor(thresholds: GestureThresholds = {}) {
    this.commitProgress = thresholds.commitProgress ?? DEFAULT_COMMIT_PROGRESS;
    this.commitVelocity = thresholds.commitVelocity ?? DEFAULT_COMMIT_VELOCITY;
    this.tapMaxDistancePx = thresholds.tapMaxDistancePx ?? DEFAULT_TAP_MAX_PX;
    this.dragSpanRatio = thresholds.dragSpanRatio ?? DEFAULT_DRAG_SPAN_RATIO;
  }

  public isDragging(): boolean {
    return this.session !== null;
  }

  public getSession(): DragSession | null {
    return this.session;
  }

  public startDrag(
    pointerId: number,
    dir: TurnDirection,
    startX: number,
    bookWidth: number,
    nowMs: number,
    initialT: number = 0
  ): DragSession {
    this.session = {
      pointerId,
      dir,
      startX,
      bookWidth: Math.max(100, bookWidth),
      currentT: Math.max(0, Math.min(1, initialT)),
      maxMovedPx: 0,
      velocity: 0,
      lastTimeMs: nowMs,
    };
    return this.session;
  }

  public updateDrag(clientX: number, nowMs: number): number | null {
    if (!this.session) return null;

    const dx = clientX - this.session.startX;
    this.session.maxMovedPx = Math.max(this.session.maxMovedPx, Math.abs(dx));

    const signedDx = this.session.dir === 'next' ? -dx : dx;
    const rawT = signedDx / (this.session.bookWidth * this.dragSpanRatio);
    const nextT = Math.max(0, Math.min(1, rawT));

    const dtSec = Math.max(0.001, (nowMs - this.session.lastTimeMs) / 1000);
    this.session.velocity = (nextT - this.session.currentT) / dtSec;
    this.session.currentT = nextT;
    this.session.lastTimeMs = nowMs;

    return nextT;
  }

  public endDrag(): DragEndDecision | null {
    const s = this.session;
    this.session = null;
    if (!s) return null;

    const isTap = s.maxMovedPx < this.tapMaxDistancePx;
    if (isTap) {
      return {
        action: 'commit',
        isTap: true,
        finalT: s.currentT,
        velocity: s.velocity,
      };
    }

    const shouldCommit =
      s.currentT > this.commitProgress || s.velocity > this.commitVelocity;

    return {
      action: shouldCommit ? 'commit' : 'cancel',
      isTap: false,
      finalT: s.currentT,
      velocity: s.velocity,
    };
  }

  public cancelDrag(): void {
    this.session = null;
  }
}
