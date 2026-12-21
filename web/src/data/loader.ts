import { decode, type DriftData } from './format';

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Pick<Response, 'ok' | 'status' | 'arrayBuffer'>>;

export class LoadAbortedError extends Error {
  constructor() {
    super('load aborted');
    this.name = 'LoadAbortedError';
  }
}

/**
 * Loads the baked data. Only the most recent request counts: starting a new
 * load aborts the previous one, and a superseded load can never resolve with
 * data, so a slow old response cannot overwrite a newer one.
 */
export class DataLoader<T = DriftData> {
  private controller: AbortController | null = null;
  private generation = 0;
  private disposed = false;

  constructor(
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
    private readonly decoder: (buffer: ArrayBuffer) => T = decode as unknown as (buffer: ArrayBuffer) => T,
  ) {}

  async load(url: string): Promise<T> {
    if (this.disposed) throw new LoadAbortedError();
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    const mine = ++this.generation;
    const stale = () => this.disposed || mine !== this.generation;

    try {
      const response = await this.fetchImpl(url, { signal: controller.signal });
      if (stale()) throw new LoadAbortedError();
      if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
      const buffer = await response.arrayBuffer();
      if (stale()) throw new LoadAbortedError();
      return this.decoder(buffer);
    } catch (error) {
      if (stale() || controller.signal.aborted) throw new LoadAbortedError();
      throw error;
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.controller?.abort();
    this.controller = null;
  }
}
