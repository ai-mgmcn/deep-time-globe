/**
 * Decoder for the map file (see pipeline/drift_pipeline/build.py).
 *
 * Everything is validated up front so the renderer can trust the arrays it gets.
 */
import {
  DriftFormatError,
  checkBelow,
  dequantize,
  need,
  nonNegativeInt,
  parseContainer,
  type Section,
} from './container';

export { DriftFormatError };

export interface Layer {
  /** Unit vectors, three.js axes. Three floats per vertex. */
  positions: Float32Array;
  /** Plate index per vertex. */
  plate: Uint16Array;
  /** Two ages per vertex: oldest and youngest age (Ma) at which the vertex exists. */
  valid: Uint16Array;
  /** Triangles (land) or line segments (outline). */
  index: Uint32Array;
}

export interface DriftData {
  /** Identifies the build; the places file must come from the same one. */
  buildId: string;
  /** Spacing of the baked time steps, in million years. */
  step: number;
  /** Oldest age in the file, in million years. */
  maxAge: number;
  timeCount: number;
  plateCount: number;
  plateIds: number[];
  attribution: string;
  /** Unit quaternions (x, y, z, w) laid out [time][plate][4]; time 0 is the present. */
  quats: Float32Array;
  land: Layer;
  lines: Layer;
}

function buildLayer(
  prefix: 'land' | 'line',
  sections: Map<string, Section>,
  plateCount: number,
  indexStride: 2 | 3,
): Layer {
  const pos = need(sections, `${prefix}Pos`, Int16Array);
  const plate = need(sections, `${prefix}Plate`, Uint16Array);
  const valid = need(sections, `${prefix}Valid`, Uint16Array);
  const index = need(sections, `${prefix}Index`, Uint32Array);
  const vertexCount = pos.length / 3;
  if (!Number.isInteger(vertexCount)) throw new DriftFormatError(`${prefix}Pos length is not a multiple of 3`);
  if (plate.length !== vertexCount || valid.length !== vertexCount * 2) {
    throw new DriftFormatError(`${prefix} attribute lengths do not match`);
  }
  if (index.length % indexStride !== 0) throw new DriftFormatError(`${prefix}Index length is invalid`);
  checkBelow(index, vertexCount, `${prefix}Index points outside the mesh`);
  checkBelow(plate, plateCount, `${prefix}Plate points outside the plates`);
  return { positions: dequantize(pos, 3), plate, valid, index };
}

export function decode(buffer: ArrayBuffer): DriftData {
  const { header, sections } = parseContainer(buffer);
  const step = nonNegativeInt(header, 'step');
  const maxAge = nonNegativeInt(header, 'maxAge');
  const timeCount = nonNegativeInt(header, 'timeCount');
  const plateCount = nonNegativeInt(header, 'plateCount');
  if (step === 0) throw new DriftFormatError('header field step is invalid');
  if (timeCount !== maxAge / step + 1) throw new DriftFormatError('time steps do not match maxAge');
  const plateIds = header['plateIds'];
  if (!Array.isArray(plateIds) || plateIds.length !== plateCount) throw new DriftFormatError('plateIds do not match plateCount');

  const quatsRaw = need(sections, 'quats', Int16Array);
  if (quatsRaw.length !== timeCount * plateCount * 4) throw new DriftFormatError('quats has the wrong length');

  return {
    buildId: typeof header['buildId'] === 'string' ? header['buildId'] : '',
    step,
    maxAge,
    timeCount,
    plateCount,
    plateIds: plateIds as number[],
    attribution: typeof header['attribution'] === 'string' ? header['attribution'] : '',
    quats: dequantize(quatsRaw, 4),
    land: buildLayer('land', sections, plateCount, 3),
    lines: buildLayer('line', sections, plateCount, 2),
  };
}
