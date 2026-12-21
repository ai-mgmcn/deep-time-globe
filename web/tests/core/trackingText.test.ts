import { describe, expect, it } from 'vitest';
import { describeSpot } from '../../src/core/trackingText';

const DEG = Math.PI / 180;

describe('describeSpot', () => {
  const today = { lon: 10 * DEG, lat: 40 * DEG };

  it('numbers the spot and says where it was, in words with a capital letter', () => {
    const info = describeSpot(3, { lon: 10 * DEG, lat: -12 * DEG }, today, 120);
    expect(info.id).toBe(3);
    expect(info.label).toBe('Spot 3');
    expect(info.where).toBe('About 12° south of the equator');
  });

  it('says how far it is from where it is today', () => {
    const info = describeSpot(1, { lon: 10 * DEG, lat: 30 * DEG }, today, 50);
    // ten degrees of latitude is about 1,100 km
    expect(info.moved).toBe('1,100 km from where it is today');
  });

  it('says so when it is about the same spot', () => {
    const info = describeSpot(2, { lon: 10 * DEG, lat: 40.1 * DEG }, today, 50);
    expect(info.moved).toBe('About the same spot as today');
  });

  it('at today there is nothing to compare', () => {
    const info = describeSpot(4, today, today, 0);
    expect(info.where).toBe('Where it is today');
    expect(info.moved).toBe('');
    expect(info.label).toBe('Spot 4');
  });

  it('treats anything under one million years as today', () => {
    expect(describeSpot(1, today, today, 0.9).where).toBe('Where it is today');
    expect(describeSpot(1, today, today, 1).where).not.toBe('Where it is today');
  });

  it('uses the plain words for the equator and the poles', () => {
    expect(describeSpot(1, { lon: 0, lat: 0 }, today, 10).where).toBe('Right on the equator');
    expect(describeSpot(1, { lon: 0, lat: 90 * DEG }, today, 10).where).toBe('At the North Pole');
  });
});
