/**
 * Decoder for the terrain file (see pipeline/drift_pipeline/relief.py).
 *
 * Little endian: "RELF", version (u16), reserved (u16), width (u32), height (u32), the height that a
 * full byte stands for in metres (f32), then width * height bytes. Row 0 is the north edge and column 0
 * is longitude -180. A byte v stands for (v / 255)^2 * maxHeightM metres, so low ground keeps detail.
 */

const MAGIC = 'RELF';
const HEADER_BYTES = 20;
const MAX_SIDE = 8192;

export class ReliefFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReliefFormatError';
  }
}

export interface Relief {
  width: number;
  height: number;
  /** The height, in metres, that the largest byte value stands for. */
  maxHeightM: number;
  /** One byte per point, row by row from north to south. */
  data: Uint8Array;
}

export function decodeRelief(buffer: ArrayBuffer): Relief {
  if (buffer.byteLength < HEADER_BYTES) throw new ReliefFormatError('not a terrain file');
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== MAGIC) throw new ReliefFormatError('not a terrain file');
  const version = view.getUint16(4, true);
  if (version !== 1) throw new ReliefFormatError(`unsupported terrain version ${version}`);
  const width = view.getUint32(8, true);
  const height = view.getUint32(12, true);
  const maxHeightM = view.getFloat32(16, true);
  if (width < 2 || height < 2 || width > MAX_SIDE || height > MAX_SIDE) throw new ReliefFormatError('terrain size is invalid');
  if (!(maxHeightM > 0) || !Number.isFinite(maxHeightM)) throw new ReliefFormatError('terrain height scale is invalid');
  if (buffer.byteLength !== HEADER_BYTES + width * height) throw new ReliefFormatError('terrain data has the wrong length');
  return { width, height, maxHeightM, data: new Uint8Array(buffer, HEADER_BYTES, width * height) };
}
