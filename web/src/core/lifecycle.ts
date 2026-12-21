/**
 * Collects cleanup callbacks so that everything a component set up
 * (listeners, observers, GPU resources, frame requests) is torn down together,
 * exactly once, in reverse order.
 */
export class Lifecycle {
  private readonly cleanups: Array<() => void> = [];
  private done = false;

  get disposed(): boolean {
    return this.done;
  }

  /** Register a cleanup. If the lifecycle is already disposed it runs immediately. */
  add(cleanup: () => void): void {
    if (this.done) {
      cleanup();
      return;
    }
    this.cleanups.push(cleanup);
  }

  /** Add an event listener that is removed on dispose. */
  listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement | Window | Document,
    type: K | string,
    handler: (event: never) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler as EventListener, options);
    this.add(() => target.removeEventListener(type, handler as EventListener, options));
  }

  dispose(): void {
    if (this.done) return;
    this.done = true;
    const errors: unknown[] = [];
    while (this.cleanups.length > 0) {
      const cleanup = this.cleanups.pop() as () => void;
      try {
        cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw new AggregateError(errors, 'cleanup failed');
  }
}
