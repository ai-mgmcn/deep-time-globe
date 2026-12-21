import { describe, expect, it } from 'vitest';
import { decode, DriftFormatError } from '../../src/data/format';
import { encode, fixtureBuffer, goodFile, goodMeta, goodSections } from '../helpers';

describe('decode', () => {
  it('reads the file the Python pipeline wrote', () => {
    const data = decode(fixtureBuffer());
    expect(data.step).toBe(5);
    expect(data.maxAge).toBe(10);
    expect(data.timeCount).toBe(3);
    expect(data.plateCount).toBe(2);
    expect(data.plateIds).toEqual([101, 202]);
    expect(data.attribution).toBe('test fixture');
    expect(data.quats).toHaveLength(3 * 2 * 4);
    // plate 1 at the oldest step is turned 40 degrees about +y
    const q = data.quats.subarray(2 * 8 + 4, 2 * 8 + 8);
    expect(q[1]).toBeCloseTo(Math.sin((20 * Math.PI) / 180), 4);
    expect(q[3]).toBeCloseTo(Math.cos((20 * Math.PI) / 180), 4);
  });

  it('gives back unit vectors and unit quaternions', () => {
    const data = decode(fixtureBuffer());
    for (let i = 0; i < data.land.positions.length; i += 3) {
      expect(Math.hypot(data.land.positions[i]!, data.land.positions[i + 1]!, data.land.positions[i + 2]!)).toBeCloseTo(1, 5);
    }
    for (let i = 0; i < data.quats.length; i += 4) {
      expect(Math.hypot(data.quats[i]!, data.quats[i + 1]!, data.quats[i + 2]!, data.quats[i + 3]!)).toBeCloseTo(1, 5);
    }
  });

  it('keeps the layers apart', () => {
    const data = decode(fixtureBuffer());
    expect([...data.land.index]).toEqual([0, 1, 2, 3, 4, 5]);
    expect([...data.lines.index]).toEqual([0, 1, 1, 2, 2, 0]);
    expect([...data.land.plate]).toEqual([0, 0, 0, 1, 1, 1]);
    expect([...data.land.valid.slice(0, 2)]).toEqual([10, 0]);
    expect([...data.land.valid.slice(6, 8)]).toEqual([10, 5]);
  });

  it('accepts a minimal hand-built file and a missing attribution', () => {
    const meta = goodMeta();
    delete meta['attribution'];
    expect(decode(encode(meta, goodSections())).attribution).toBe('');
    expect(decode(goodFile()).plateCount).toBe(1);
  });

  it('leaves zero vectors alone instead of dividing by zero', () => {
    const sections = goodSections();
    sections['landPos'] = new Int16Array(9);
    const data = decode(encode(goodMeta(), sections));
    expect([...data.land.positions]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('decode rejects bad files', () => {
  const expectError = (buffer: ArrayBuffer, message: RegExp) => {
    expect(() => decode(buffer)).toThrow(DriftFormatError);
    expect(() => decode(buffer)).toThrow(message);
  };

  it('wrong magic or too short', () => {
    const bytes = new Uint8Array(goodFile());
    bytes[0] = 0x58;
    expectError(bytes.buffer, /not a Drift file/);
    expectError(new ArrayBuffer(5), /not a Drift file/);
  });

  it('wrong version', () => {
    const bytes = new Uint8Array(goodFile());
    new DataView(bytes.buffer).setUint16(4, 9, true);
    expectError(bytes.buffer, /unsupported version 9/);
  });

  it('truncated header', () => {
    expectError(goodFile().slice(0, 14), /truncated header/);
  });

  it('header that is not JSON, not UTF-8, or not an object with sections', () => {
    const mutate = (patch: (bytes: Uint8Array) => void) => {
      const bytes = new Uint8Array(goodFile());
      patch(bytes);
      return bytes.buffer;
    };
    expectError(mutate((b) => (b[12] = 0x7a)), /bad header/);
    expectError(mutate((b) => (b[12] = 0xff)), /bad header/);
    const noSections = new TextEncoder().encode('{"a":1}   ');
    const bytes = new Uint8Array(12 + noSections.length);
    bytes.set([0x44, 0x52, 0x46, 0x54], 0);
    new DataView(bytes.buffer).setUint16(4, 1, true);
    new DataView(bytes.buffer).setUint32(8, noSections.length, true);
    bytes.set(noSections, 12);
    expectError(bytes.buffer, /bad header/);
    const jsonNull = new TextEncoder().encode('null');
    const nullBytes = new Uint8Array(12 + jsonNull.length);
    nullBytes.set([0x44, 0x52, 0x46, 0x54], 0);
    new DataView(nullBytes.buffer).setUint16(4, 1, true);
    new DataView(nullBytes.buffer).setUint32(8, jsonNull.length, true);
    nullBytes.set(jsonNull, 12);
    expectError(nullBytes.buffer, /bad header/);
  });

  it('a section that runs past the end', () => {
    expectError(goodFile().slice(0, goodFile().byteLength - 8), /truncated/);
  });

  it('an unknown data type or an impossible offset', () => {
    const unknown = encode(goodMeta(), goodSections(), {
      sections: [{ name: 'quats', dtype: 'f64', length: 1, offset: 0 }],
    });
    expectError(unknown, /unknown dtype f64/);
    const sections = goodSections();
    const bad = encode(goodMeta(), sections, {
      sections: [{ name: 'quats', dtype: 'i16', length: 2, offset: -4 }],
    });
    expectError(bad, /quats is truncated/);
  });

  it.each([
    ['step is zero', { step: 0 }, /step/],
    ['negative field', { maxAge: -5 }, /maxAge/],
    ['fractional field', { timeCount: 2.5 }, /timeCount/],
    ['non-number field', { plateCount: 'many' }, /plateCount/],
    ['time steps that do not match', { timeCount: 4 }, /time steps/],
    ['plateIds of the wrong length', { plateIds: [1, 2] }, /plateIds/],
    ['plateIds that is not a list', { plateIds: 'x' }, /plateIds/],
  ])('header: %s', (_name, patch, message) => {
    expectError(encode({ ...goodMeta(), ...patch }, goodSections()), message);
  });

  it.each([
    ['missing quats', (s: ReturnType<typeof goodSections>) => delete (s as Record<string, unknown>)['quats'], /missing section quats/],
    ['quats of the wrong length', (s: ReturnType<typeof goodSections>) => (s['quats'] = new Int16Array(8)), /quats has the wrong length/],
    ['wrong array type', (s: ReturnType<typeof goodSections>) => (s['landPlate'] = new Int16Array([0, 0, 0])), /missing section landPlate/],
    ['positions not a multiple of 3', (s: ReturnType<typeof goodSections>) => (s['landPos'] = new Int16Array(8)), /multiple of 3/],
    ['plate attribute of the wrong length', (s: ReturnType<typeof goodSections>) => (s['landPlate'] = new Uint16Array([0, 0])), /do not match/],
    ['valid attribute of the wrong length', (s: ReturnType<typeof goodSections>) => (s['landValid'] = new Uint16Array([1, 0])), /do not match/],
    ['land index not a multiple of 3', (s: ReturnType<typeof goodSections>) => (s['landIndex'] = new Uint32Array([0, 1])), /landIndex length/],
    ['line index not a multiple of 2', (s: ReturnType<typeof goodSections>) => (s['lineIndex'] = new Uint32Array([0, 1, 0])), /lineIndex length/],
    ['index outside the mesh', (s: ReturnType<typeof goodSections>) => (s['landIndex'] = new Uint32Array([0, 1, 7])), /outside the mesh/],
    ['plate outside the plates', (s: ReturnType<typeof goodSections>) => (s['landPlate'] = new Uint16Array([0, 3, 0])), /outside the plates/],
  ])('sections: %s', (_name, patch, message) => {
    const sections = goodSections();
    patch(sections);
    expectError(encode(goodMeta(), sections), message);
  });
});
