/**
 * The Drift binary container (see pipeline/drift_pipeline/binfmt.py): a JSON header plus
 * typed-array sections. Used by both the map file and the places file.
 */

const MAGIC = 'DRFT';
const VERSION = 1;
export const QUANT = 32767;

export class DriftFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriftFormatError';
  }
}

export type Section = Int16Array | Uint16Array | Uint32Array;

export interface Container {
  header: Record<string, unknown>;
  sections: Map<string, Section>;
}

interface SectionEntry {
  name: string;
  dtype: 'i16' | 'u16' | 'u32';
  length: number;
  offset: number;
}

const SIZES = { i16: 2, u16: 2, u32: 4 } as const;

function readSection(payload: DataView, entry: SectionEntry): Section {
  const size = SIZES[entry.dtype];
  if (size === undefined) throw new DriftFormatError(`unknown dtype ${String(entry.dtype)}`);
  const start = payload.byteOffset + entry.offset;
  const bytes = entry.length * size;
  if (entry.offset < 0 || entry.length < 0 || entry.offset + bytes > payload.byteLength) {
    throw new DriftFormatError(`section ${entry.name} is truncated`);
  }
  // Copy: the payload is not necessarily aligned for typed-array views.
  const copy = payload.buffer.slice(start, start + bytes);
  if (entry.dtype === 'i16') return new Int16Array(copy);
  if (entry.dtype === 'u16') return new Uint16Array(copy);
  return new Uint32Array(copy);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function parseContainer(buffer: ArrayBuffer): Container {
  if (buffer.byteLength < 12) throw new DriftFormatError('not a Drift file');
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== MAGIC) throw new DriftFormatError('not a Drift file');
  const version = view.getUint16(4, true);
  if (version !== VERSION) throw new DriftFormatError(`unsupported version ${version}`);
  const headerLength = view.getUint32(8, true);
  const headerEnd = 12 + headerLength;
  if (headerEnd > buffer.byteLength) throw new DriftFormatError('truncated header');

  let header: unknown;
  try {
    header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 12, headerLength)));
  } catch {
    throw new DriftFormatError('bad header');
  }
  if (!isRecord(header) || !Array.isArray(header['sections'])) throw new DriftFormatError('bad header');

  const payload = new DataView(buffer, headerEnd);
  const sections = new Map<string, Section>();
  for (const entry of header['sections'] as SectionEntry[]) sections.set(entry.name, readSection(payload, entry));
  return { header, sections };
}

export function nonNegativeInt(header: Record<string, unknown>, key: string): number {
  const value = header[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new DriftFormatError(`header field ${key} is invalid`);
  }
  return value;
}

export function need<T extends Section>(sections: Map<string, Section>, name: string, ctor: new (...args: never[]) => T): T {
  const array = sections.get(name);
  if (!array || !(array instanceof ctor)) throw new DriftFormatError(`missing section ${name}`);
  return array;
}

/** int16 -> float, re-normalising every group of `groupSize` components to unit length. */
export function dequantize(values: Int16Array, groupSize: 3 | 4): Float32Array {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i += groupSize) {
    let sum = 0;
    for (let k = 0; k < groupSize; k++) {
      const v = (values[i + k] as number) / QUANT;
      out[i + k] = v;
      sum += v * v;
    }
    const scale = sum > 0 ? 1 / Math.sqrt(sum) : 1;
    for (let k = 0; k < groupSize; k++) out[i + k] = (out[i + k] as number) * scale;
  }
  return out;
}

/** Checks that every index is below `limit`. */
export function checkBelow(values: ArrayLike<number>, limit: number, message: string): void {
  for (let i = 0; i < values.length; i++) if ((values[i] as number) >= limit) throw new DriftFormatError(message);
}
