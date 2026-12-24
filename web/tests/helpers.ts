import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi, type Mock } from 'vitest';
import { decode, type DriftData } from '../src/data/format';
import type { RendererLike } from '../src/render/globe';
import type { Scheduler } from '../src/app';

export function fixtureBuffer(): ArrayBuffer {
  const bytes = readFileSync(join(import.meta.dirname, 'fixtures', 'tiny.drift.bin'));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function fixtureData(): DriftData {
  return decode(fixtureBuffer());
}

type Section = Int16Array | Uint16Array | Uint32Array;

/** Builds a data file from scratch so tests can break exactly one thing at a time. */
export function encode(meta: Record<string, unknown>, sections: Record<string, Section>, extraHeader: Record<string, unknown> = {}): ArrayBuffer {
  const entries: Array<{ name: string; dtype: string; length: number; offset: number }> = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;
  for (const [name, array] of Object.entries(sections)) {
    const dtype = array instanceof Int16Array ? 'i16' : array instanceof Uint16Array ? 'u16' : 'u32';
    while (offset % 4) {
      chunks.push(new Uint8Array(1));
      offset += 1;
    }
    entries.push({ name, dtype, length: array.length, offset });
    chunks.push(new Uint8Array(array.buffer.slice(array.byteOffset, array.byteOffset + array.byteLength)));
    offset += array.byteLength;
  }
  let header = new TextEncoder().encode(JSON.stringify({ ...meta, sections: entries, ...extraHeader }));
  const pad = (4 - (header.length % 4)) % 4;
  if (pad) header = new Uint8Array([...header, ...new Array<number>(pad).fill(32)]);
  const total = 12 + header.length + offset;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out.set([0x44, 0x52, 0x46, 0x54], 0);
  view.setUint16(4, 1, true);
  view.setUint32(8, header.length, true);
  out.set(header, 12);
  let at = 12 + header.length;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out.buffer;
}

export function goodMeta(): Record<string, unknown> {
  return { step: 5, maxAge: 10, timeCount: 3, plateCount: 1, plateIds: [1], attribution: 'x' };
}

export function goodSections(): Record<string, Section> {
  return {
    quats: new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0, 0, 0, 32767]),
    landPos: new Int16Array([0, 0, 32767, 0, 19660, 26214, 19660, 0, 26214]),
    landPlate: new Uint16Array([0, 0, 0]),
    landValid: new Uint16Array([10, 0, 10, 0, 10, 0]),
    landIndex: new Uint32Array([0, 1, 2]),
    linePos: new Int16Array([0, 0, 32767, 0, 19660, 26214]),
    linePlate: new Uint16Array([0, 0]),
    lineValid: new Uint16Array([10, 0, 10, 0]),
    lineIndex: new Uint32Array([0, 1]),
  };
}

export function goodFile(): ArrayBuffer {
  return encode(goodMeta(), goodSections());
}

export class FakeScheduler implements Scheduler {
  private next = 1;
  readonly pending = new Map<number, (time: number) => void>();
  requested = 0;
  cancelled = 0;

  request(callback: (time: number) => void): number {
    const handle = this.next++;
    this.requested += 1;
    this.pending.set(handle, callback);
    return handle;
  }

  cancel(handle: number): void {
    this.cancelled += 1;
    this.pending.delete(handle);
  }

  /** Run the one pending frame at `time` (milliseconds). */
  step(time: number): void {
    const [entry] = [...this.pending.entries()];
    if (!entry) throw new Error('no frame pending');
    this.pending.delete(entry[0]);
    entry[1](time);
  }
}

export interface StubRenderer extends RendererLike {
  calls: string[];
  render: Mock<RendererLike['render']>;
  dispose: Mock<() => void>;
  forceContextLoss: Mock<() => void>;
  setSize: Mock<RendererLike['setSize']>;
  setPixelRatio: Mock<RendererLike['setPixelRatio']>;
}

export function stubRenderer(): StubRenderer {
  const calls: string[] = [];
  return {
    calls,
    render: vi.fn<RendererLike['render']>(() => {
      calls.push('render');
    }),
    dispose: vi.fn<() => void>(() => {
      calls.push('dispose');
    }),
    forceContextLoss: vi.fn<() => void>(),
    setSize: vi.fn<RendererLike['setSize']>(),
    setPixelRatio: vi.fn<RendererLike['setPixelRatio']>(),
    info: { memory: { geometries: 5, textures: 1 } },
  };
}

/**
 * Records every addEventListener / removeEventListener so a test can prove that
 * nothing is left attached after teardown.
 */
export function trackListeners() {
  const live = new Map<EventTarget, Map<string, Set<unknown>>>();
  const originalAdd = EventTarget.prototype.addEventListener;
  const originalRemove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, listener: unknown, options?: unknown) {
    if (listener) {
      const byType = live.get(this) ?? new Map<string, Set<unknown>>();
      const set = byType.get(type) ?? new Set<unknown>();
      set.add(listener);
      byType.set(type, set);
      live.set(this, byType);
    }
    return originalAdd.call(this, type, listener as EventListener, options as AddEventListenerOptions);
  } as typeof EventTarget.prototype.addEventListener;
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, listener: unknown, options?: unknown) {
    live.get(this)?.get(type)?.delete(listener);
    return originalRemove.call(this, type, listener as EventListener, options as EventListenerOptions);
  } as typeof EventTarget.prototype.removeEventListener;
  return {
    /** Listeners still attached to the long-lived targets (window, document). */
    leaked(): string[] {
      const out: string[] = [];
      for (const target of [window as EventTarget, document as EventTarget]) {
        for (const [type, set] of live.get(target) ?? []) {
          if (set.size > 0) out.push(`${target === window ? 'window' : 'document'}:${type}`);
        }
      }
      return out;
    },
    /** Listeners attached to any element that is still connected to the page. */
    leakedOnConnected(): string[] {
      const out: string[] = [];
      for (const [target, byType] of live) {
        if (target instanceof Node && target.isConnected) {
          for (const [type, set] of byType) if (set.size > 0) out.push(`${(target as Element).tagName}:${type}`);
        }
      }
      return out;
    },
    restore() {
      EventTarget.prototype.addEventListener = originalAdd;
      EventTarget.prototype.removeEventListener = originalRemove;
    },
  };
}

/** Builds a terrain file from scratch so tests can break exactly one thing at a time. */
export function reliefBuffer(
  width: number,
  height: number,
  maxHeightM: number,
  bytes: number[],
  options: { magic?: string; version?: number } = {},
): ArrayBuffer {
  const out = new ArrayBuffer(20 + bytes.length);
  const view = new DataView(out);
  const magic = options.magic ?? 'RELF';
  for (let i = 0; i < 4; i++) view.setUint8(i, magic.charCodeAt(i));
  view.setUint16(4, options.version ?? 1, true);
  view.setUint32(8, width, true);
  view.setUint32(12, height, true);
  view.setFloat32(16, maxHeightM, true);
  new Uint8Array(out, 20).set(bytes);
  return out;
}
