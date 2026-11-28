export type AnimationLifecycle = 'idle' | 'dragging' | 'settling';

export interface SpringOptions {
  stiffness?: number;
  damping?: number;
  reducedMotion?: boolean;
}

export interface AnimationScheduler {
  now: () => number;
  requestFrame: (cb: (ts: number) => void) => number;
  cancelFrame: (id: number) => void;
}

const defaultScheduler: AnimationScheduler = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  requestFrame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (id) => cancelAnimationFrame(id),
};

interface ActiveSpring {
  value: number;
  velocity: number;
  target: number;
  stiffness: number;
  damping: number;
  onUpdate: (value: number) => void;
  onComplete: () => void;
}

/**
 * Single-loop requestAnimationFrame controller with clamped delta-time
 * and frame-rate-independent damped harmonic spring physics.
 */
export class AnimationController {
  private readonly scheduler: AnimationScheduler;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private activeSpring: ActiveSpring | null = null;
  private lifecycle: AnimationLifecycle = 'idle';

  constructor(scheduler: AnimationScheduler = defaultScheduler) {
    this.scheduler = scheduler;
  }

  public getLifecycle(): AnimationLifecycle {
    return this.lifecycle;
  }

  public beginDrag(): void {
    this.cancelLoop();
    this.activeSpring = null;
    this.lifecycle = 'dragging';
  }

  public animateTo(
    fromValue: number,
    targetValue: number,
    onUpdate: (value: number) => void,
    onComplete: () => void,
    options: SpringOptions = {}
  ): void {
    this.cancelLoop();

    if (options.reducedMotion) {
      this.activeSpring = null;
      this.lifecycle = 'idle';
      onUpdate(targetValue);
      onComplete();
      return;
    }

    this.lifecycle = 'settling';
    this.activeSpring = {
      value: fromValue,
      velocity: 0,
      target: targetValue,
      stiffness: options.stiffness ?? 170,
      damping: options.damping ?? 26,
      onUpdate,
      onComplete,
    };

    this.lastTimestamp = this.scheduler.now();
    this.rafId = this.scheduler.requestFrame(this.tick);
  }

  /**
   * Advances the spring simulation by one step with dt clamped to 0.032s.
   * Exposed as public for deterministic unit testing.
   */
  public step(nowMs: number): boolean {
    if (!this.activeSpring) {
      this.lifecycle = 'idle';
      return false;
    }

    const rawDt = (nowMs - this.lastTimestamp) / 1000;
    const dt = Math.min(0.032, rawDt > 0 ? rawDt : 0.016);
    this.lastTimestamp = nowMs;

    const s = this.activeSpring;
    const displacement = s.value - s.target;
    s.velocity += (-s.stiffness * displacement - s.damping * s.velocity) * dt;
    s.value += s.velocity * dt;

    const settled =
      Math.abs(s.value - s.target) < 0.002 && Math.abs(s.velocity) < 0.02;

    if (settled) {
      const finalTarget = s.target;
      const done = s.onComplete;
      const update = s.onUpdate;
      this.activeSpring = null;
      this.lifecycle = 'idle';
      update(finalTarget);
      done();
      return false;
    }

    s.onUpdate(s.value);
    return true;
  }

  private tick = (nowMs: number): void => {
    this.rafId = null;
    const shouldContinue = this.step(nowMs);
    if (shouldContinue && this.activeSpring && this.rafId === null) {
      this.rafId = this.scheduler.requestFrame(this.tick);
    }
  };

  public cancel(): void {
    this.cancelLoop();
    this.activeSpring = null;
    this.lifecycle = 'idle';
  }

  private cancelLoop(): void {
    if (this.rafId !== null) {
      this.scheduler.cancelFrame(this.rafId);
      this.rafId = null;
    }
  }

  public destroy(): void {
    this.cancel();
  }
}
