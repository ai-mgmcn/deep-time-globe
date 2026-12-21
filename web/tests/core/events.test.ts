import { describe, expect, it } from 'vitest';
import { EVENTS, MOMENTS } from '../../src/content/events';
import { EVENT_WINDOW, eventAt, formatAge } from '../../src/core/events';

describe('eventAt', () => {
  it('finds an event at and near its age', () => {
    expect(eventAt(250)?.title).toBe('Pangaea');
    expect(eventAt(250 + EVENT_WINDOW)?.title).toBe('Pangaea');
    expect(eventAt(0)?.title).toBe('Today');
  });

  it('returns null away from every event', () => {
    expect(eventAt(80)).toBeNull();
    expect(eventAt(250 + EVENT_WINDOW + 1)).toBeNull();
  });

  it('picks the closest of two candidates', () => {
    const events = [
      { age: 10, title: 'Ten', caption: '', slow: false },
      { age: 18, title: 'Eighteen', caption: '', slow: false },
    ];
    expect(eventAt(15, events)?.title).toBe('Eighteen');
    expect(eventAt(13, events)?.title).toBe('Ten');
  });

  it('uses a custom list', () => {
    expect(eventAt(5, [{ age: 6, title: 'Six', caption: '', slow: false }])?.title).toBe('Six');
  });

  it('has sorted, unique ages, and plain-language text', () => {
    const ages = EVENTS.map((e) => e.age);
    expect([...ages].sort((a, b) => a - b)).toEqual(ages);
    expect(new Set(ages).size).toBe(ages.length);
    for (const event of EVENTS) expect(event.caption.length).toBeGreaterThan(10);
  });

  it('keeps every story short enough to read in one glance', () => {
    for (const event of EVENTS) expect(event.caption.length).toBeLessThanOrEqual(200);
  });

  it('offers every event except today as a moment, nearest first', () => {
    expect(MOMENTS.map((m) => m.age)).toEqual(EVENTS.filter((e) => e.age >= 10).map((e) => e.age));
    expect(MOMENTS.some((m) => m.age < 10)).toBe(false);
    expect(MOMENTS.map((m) => m.label)).toContain('Snowball Earth');
  });
});

describe('formatAge', () => {
  it.each([
    [0, 'Today'],
    [0.4, 'Today'],
    [-3, 'Today'],
    [1, '1 million years ago'],
    [249.6, '250 million years ago'],
    [999, '999 million years ago'],
    [1000, '1 billion years ago'],
    [1500, '1.5 billion years ago'],
  ])('%s -> %s', (age, text) => {
    expect(formatAge(age)).toBe(text);
  });
});
