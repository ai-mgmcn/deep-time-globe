import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ReliefFormatError, decodeRelief } from '../../src/data/relief';
import { reliefBuffer } from '../helpers';

describe('decodeRelief', () => {
  it('reads the header and the bytes', () => {
    const relief = decodeRelief(reliefBuffer(4, 2, 6500, [0, 1, 2, 3, 250, 251, 254, 255]));
    expect(relief.width).toBe(4);
    expect(relief.height).toBe(2);
    expect(relief.maxHeightM).toBe(6500);
    expect(Array.from(relief.data)).toEqual([0, 1, 2, 3, 250, 251, 254, 255]);
  });

  it.each([
    ['too short', () => new ArrayBuffer(8)],
    ['the wrong magic', () => reliefBuffer(2, 2, 6500, [0, 0, 0, 0], { magic: 'XXXX' })],
    ['an unknown version', () => reliefBuffer(2, 2, 6500, [0, 0, 0, 0], { version: 2 })],
    ['a width that is too small', () => reliefBuffer(1, 2, 6500, [0, 0])],
    ['a size that is too large', () => reliefBuffer(9000, 2, 6500, [])],
    ['a height scale of zero', () => reliefBuffer(2, 2, 0, [0, 0, 0, 0])],
    ['a height scale that is not a number', () => reliefBuffer(2, 2, Number.NaN, [0, 0, 0, 0])],
    ['missing data', () => reliefBuffer(2, 2, 6500, [0, 0, 0])],
    ['extra data', () => reliefBuffer(2, 2, 6500, [0, 0, 0, 0, 0])],
  ])('rejects a file with %s', (_name, make) => {
    expect(() => decodeRelief(make())).toThrow(ReliefFormatError);
  });
});

describe('the tiny terrain file made by the Python writer', () => {
  it('decodes to the grid the writer was given', () => {
    const bytes = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'tiny.relief.bin'));
    const relief = decodeRelief(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(relief.width).toBe(8);
    expect(relief.height).toBe(4);
    expect(relief.maxHeightM).toBe(6500);
    expect(Array.from(relief.data)).toEqual(Array.from({ length: 32 }, (_, i) => i * 8));
  });
});
