import { TICK_DT } from '@shared/game/types';

/**
 * Fixed-timestep loop ("Fix Your Timestep"): physics always advances in
 * exact 1/60 s ticks; rendering happens every animation frame with an
 * interpolation factor. `timeScale` enables slow-motion / hit-stop.
 */
export class GameLoop {
  timeScale = 1;
  paused = false;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;

  constructor(
    private readonly onStep: () => void,
    private readonly onRender: (alpha: number, realDt: number, gameDt: number) => void,
    private readonly maxStepsPerFrame = 8,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    const realDt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    let gameDt = 0;
    if (!this.paused) {
      gameDt = realDt * this.timeScale;
      this.acc += gameDt;
      let steps = 0;
      while (this.acc >= TICK_DT && steps < this.maxStepsPerFrame) {
        this.onStep();
        this.acc -= TICK_DT;
        steps++;
      }
      if (steps === this.maxStepsPerFrame) this.acc = 0; // avoid spiral of death
    }
    this.onRender(this.acc / TICK_DT, realDt, gameDt);
    this.raf = requestAnimationFrame(this.frame);
  };
}
