import { describe, expect, it, vi } from 'vitest';
import { DataLoader, LoadAbortedError, type FetchLike } from '../../src/data/loader';
import { DriftFormatError } from '../../src/data/format';
import { fixtureBuffer } from '../helpers';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const ok = (buffer: ArrayBuffer) => ({ ok: true, status: 200, arrayBuffer: async () => buffer });

describe('DataLoader', () => {
  it('loads and decodes', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => ok(fixtureBuffer()));
    const data = await new DataLoader(fetchImpl).load('/x.bin');
    expect(data.plateCount).toBe(2);
    expect(fetchImpl).toHaveBeenCalledWith('/x.bin', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it('reports HTTP errors with the status', async () => {
    const loader = new DataLoader(async () => ({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) }));
    await expect(loader.load('/x.bin')).rejects.toThrow(/HTTP 503/);
  });

  it('passes decode errors through', async () => {
    const loader = new DataLoader(async () => ok(new ArrayBuffer(20)));
    await expect(loader.load('/x.bin')).rejects.toBeInstanceOf(DriftFormatError);
  });

  it('passes network errors through', async () => {
    const loader = new DataLoader(async () => {
      throw new TypeError('offline');
    });
    await expect(loader.load('/x.bin')).rejects.toThrow('offline');
  });

  it('a newer load wins: the older one is aborted and can never resolve with data', async () => {
    const first = deferred<ReturnType<typeof ok>>();
    const second = deferred<ReturnType<typeof ok>>();
    const signals: AbortSignal[] = [];
    const queue = [first, second];
    const loader = new DataLoader(async (_url, init) => {
      signals.push(init!.signal!);
      return queue.shift()!.promise;
    });
    const a = loader.load('/a');
    const b = loader.load('/b');
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false);
    // The slow old response arrives last and must be ignored.
    second.resolve(ok(fixtureBuffer()));
    first.resolve(ok(fixtureBuffer()));
    await expect(b).resolves.toMatchObject({ plateCount: 2 });
    await expect(a).rejects.toBeInstanceOf(LoadAbortedError);
  });

  it('a superseded load is also dropped if it is superseded while reading the body', async () => {
    const body = deferred<ArrayBuffer>();
    let calls = 0;
    const loader = new DataLoader(async () => {
      calls += 1;
      if (calls === 1) return { ok: true, status: 200, arrayBuffer: () => body.promise };
      return ok(fixtureBuffer());
    });
    const a = loader.load('/a');
    await Promise.resolve();
    const b = loader.load('/b');
    body.resolve(fixtureBuffer());
    await expect(b).resolves.toBeDefined();
    await expect(a).rejects.toBeInstanceOf(LoadAbortedError);
  });

  it('turns an abort rejection into LoadAbortedError', async () => {
    const loader = new DataLoader(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const pending = loader.load('/a');
    loader.dispose();
    await expect(pending).rejects.toBeInstanceOf(LoadAbortedError);
  });

  it('refuses to load after dispose and dispose is idempotent', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => ok(fixtureBuffer()));
    const loader = new DataLoader(fetchImpl);
    loader.dispose();
    loader.dispose();
    await expect(loader.load('/a')).rejects.toBeInstanceOf(LoadAbortedError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('disposing while the body is being read drops the result', async () => {
    const body = deferred<ArrayBuffer>();
    const loader = new DataLoader(async () => ({ ok: true, status: 200, arrayBuffer: () => body.promise }));
    const pending = loader.load('/a');
    await Promise.resolve();
    await Promise.resolve();
    loader.dispose();
    body.resolve(fixtureBuffer());
    await expect(pending).rejects.toBeInstanceOf(LoadAbortedError);
  });

  it('uses the global fetch by default', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(fixtureBuffer()));
    await expect(new DataLoader().load('/x.bin')).resolves.toMatchObject({ plateCount: 2 });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
