import { describe, expect, it } from 'vitest';
import { ERUPTIONS, GLACIAL_DEPOSITS, ICE_EPISODES, ICE_STAGES, type Eruption, type GlacialDeposits } from '../../src/content/climate';
import { MAX_SITES, eruptionLabel, eruptionLevels, glacialLevels, iceAt, iceLabel, resolveSites, strongestSite, GLACIAL_EASE, greenAt, PLANTS_BEGIN, FORESTS_BY, type Site } from '../../src/core/climate';
import { lonLatToVec } from '../../src/core/geo';

describe('ice stages', () => {
  it('are sorted by age, start today and reach the oldest map', () => {
    const ages = ICE_STAGES.map((s) => s.age);
    expect(ages[0]).toBe(0);
    expect(ages[ages.length - 1]).toBeGreaterThanOrEqual(1000);
    expect([...ages].sort((a, b) => a - b)).toEqual(ages);
    expect(new Set(ages).size).toBe(ages.length);
    for (const s of ICE_STAGES) {
      expect(s.north).toBeGreaterThanOrEqual(0);
      expect(s.north).toBeLessThanOrEqual(90);
      expect(s.south).toBeGreaterThanOrEqual(0);
      expect(s.south).toBeLessThanOrEqual(90);
    }
  });

  it('every labelled episode sits inside a time when the ice is really there', () => {
    for (const episode of ICE_EPISODES) {
      expect(episode.from).toBeGreaterThan(episode.to);
      // A little inside each end: the ice lines start and end at exactly 90 degrees, with no ice.
      for (const age of [episode.from - 0.25, (episode.from + episode.to) / 2, episode.to + 0.25]) {
        const ice = iceAt(age);
        // Either an ice line is drawn, or (the Cryogenian, Greenland) the ice patches show.
        const drawnAsLine = Math.min(ice.north, ice.south) < 89.99;
        const drawnAsDeposits = [...glacialLevels(age)].some((level) => level > 0.05);
        expect(drawnAsLine || drawnAsDeposits, `${episode.name} at ${age}`).toBe(true);
        expect(iceLabel(age), `${episode.name} at ${age}`).not.toBeNull();
      }
    }
  });
});

describe('iceAt', () => {
  it('shows today: a line of ice round the south pole, and none in the north (Greenland is a patch)', () => {
    const today = iceAt(0);
    expect(today.south).toBe(63);
    expect(today.north).toBe(90);
  });

  it('is labelled wherever an ice line is drawn: no ice without a name', () => {
    for (let age = 0; age <= 1000; age += 0.5) {
      const ice = iceAt(age);
      if (Math.min(ice.north, ice.south) < 89.99) expect(iceLabel(age), `age ${age}`).not.toBeNull();
    }
  });

  it('does not stretch the Late Ordovician ice beyond the Hirnantian and its short rise and fall', () => {
    expect(iceAt(449).south).toBe(90);
    expect(iceAt(444).south).toBeLessThanOrEqual(56);
    expect(iceAt(440).south).toBe(90);
  });

  it('shows a southern-only ice age 300 million years ago, reaching about 50 degrees south', () => {
    const ice = iceAt(300);
    expect(ice.south).toBeLessThanOrEqual(55);
    expect(ice.north).toBe(90);
    expect(ice.icehouse).toBeGreaterThan(0.9);
  });

  it('draws no band of ice, and no sea ice, in the Cryogenian: its deposits are marked instead', () => {
    for (const age of [700, 688, 640, 655]) {
      const ice = iceAt(age);
      expect(ice.north).toBe(90);
      expect(ice.south).toBe(90);
      expect(ice.seaNorth).toBe(90);
      expect(ice.seaSouth).toBe(90);
      expect(ice.icehouse).toBe(0);
    }
  });

  it('is ice-free in the warm times in between', () => {
    for (const age of [100, 200, 250, 400, 540, 655, 700, 800, 1000]) {
      const ice = iceAt(age);
      expect(ice.north, `north ${age}`).toBe(90);
      expect(ice.south, `south ${age}`).toBe(90);
      expect(ice.icehouse).toBe(0);
    }
  });

  it('has the Antarctic ice grow in between 36 and 28 million years ago, and no northern line at all', () => {
    expect(iceAt(40).south).toBe(90);
    expect(iceAt(35).south).toBeLessThan(90);
    expect(iceAt(20).south).toBe(63);
    for (const age of [0, 1, 20, 100]) expect(iceAt(age).north).toBe(90);
  });

  it('puts sea ice 10 degrees nearer the pole than land ice outside a Snowball', () => {
    const ice = iceAt(0);
    expect(ice.seaSouth).toBe(73);
    expect(ice.seaNorth).toBe(90);
    expect(iceAt(100).seaSouth).toBe(90);
  });

  it('has no stage between 456 and 1000 million years ago, so the Cryogenian is plain ice-free for the lines', () => {
    const between = ICE_STAGES.filter((stage) => stage.age > 456 && stage.age < 1000);
    expect(between).toEqual([]);
  });

  it('moves in a straight line between stages and clamps outside them', () => {
    const stages = [
      { age: 0, north: 90, south: 40 },
      { age: 10, north: 50, south: 60 },
    ];
    const mid = iceAt(5, stages);
    expect(mid.north).toBeCloseTo(70);
    expect(mid.south).toBeCloseTo(50);
    expect(iceAt(-5, stages).south).toBe(40);
    expect(iceAt(99, stages).north).toBe(50);
  });
});

describe('iceLabel', () => {
  it('names the ice times and nothing else', () => {
    expect(iceLabel(1)).toBe('Ice at both poles');
    expect(iceLabel(20)).toBe('Antarctic ice sheet');
    expect(iceLabel(295)).toBe('Ice age: Late Paleozoic');
    expect(iceLabel(445)).toBe('Ice age: Late Ordovician');
    expect(iceLabel(640)).toBe('Snowball Earth: Marinoan');
    expect(iceLabel(700)).toBe('Snowball Earth: Sturtian');
    expect(iceLabel(100)).toBeNull();
    expect(iceLabel(655)).toBeNull();
  });
});

describe('eruptions', () => {
  it('have a name, plausible ages and places on Earth, and fit the globe', () => {
    let places = 0;
    for (const eruption of ERUPTIONS) {
      expect(eruption.name.length).toBeGreaterThan(3);
      expect(eruption.age).toBeGreaterThan(0);
      expect(eruption.span).toBeGreaterThan(0);
      expect(eruption.radius).toBeGreaterThan(0);
      expect(eruption.radius).toBeLessThanOrEqual(15);
      expect(eruption.places.length).toBeGreaterThan(0);
      for (const place of eruption.places) {
        expect(Math.abs(place.lat)).toBeLessThanOrEqual(90);
        expect(Math.abs(place.lon)).toBeLessThanOrEqual(180);
        places += 1;
      }
    }
    expect(places).toBeLessThanOrEqual(MAX_SITES);
  });

  it('are listed oldest first, each once', () => {
    const ages = ERUPTIONS.map((e) => e.age);
    expect([...ages].sort((a, b) => b - a)).toEqual(ages);
    expect(new Set(ERUPTIONS.map((e) => e.name)).size).toBe(ERUPTIONS.length);
  });

  it('have no country names in what people read', () => {
    const banned = /china|russia|india|brazil|canada|morocco|usa|united|namibia|south africa|ethiopia|greenland|scotland/i;
    for (const eruption of ERUPTIONS) expect(eruption.name).not.toMatch(banned);
  });
});

describe('eruptionLevels', () => {
  const test: Eruption[] = [{ name: 'Test Traps', age: 100, span: 2, radius: 5, places: [{ lat: 0, lon: 0 }] }];

  it('is full across the main phase and zero well away from it', () => {
    expect(eruptionLevels(100, test)[0]).toBe(1);
    expect(eruptionLevels(100.9, test)[0]).toBe(1);
    expect(eruptionLevels(99.1, test)[0]).toBe(1);
    expect(eruptionLevels(110, test)[0]).toBe(0);
    expect(eruptionLevels(90, test)[0]).toBe(0);
  });

  it('eases out over 2.5 million years on both sides', () => {
    const before = eruptionLevels(102.25, test)[0] as number; // 1.25 Myr beyond the 1 Myr half-span
    const after = eruptionLevels(97.75, test)[0] as number;
    expect(before).toBeCloseTo(0.5, 5);
    expect(after).toBeCloseTo(0.5, 5);
    expect(eruptionLevels(103.5, test)[0]).toBe(0);
    expect(eruptionLevels(101.5, test)[0] as number).toBeLessThan(1);
    expect(eruptionLevels(101.5, test)[0] as number).toBeGreaterThan(0.5);
  });

  it('has one level per eruption, and the real ones are lit at their ages', () => {
    const levels = eruptionLevels(66);
    expect(levels).toHaveLength(ERUPTIONS.length);
    expect(levels[ERUPTIONS.findIndex((e) => e.name === 'Deccan Traps')]).toBe(1);
    expect(levels[ERUPTIONS.findIndex((e) => e.name === 'Siberian Traps')]).toBe(0);
  });
});

describe('eruptionLabel', () => {
  it('names the strongest eruption that is glowing', () => {
    expect(eruptionLabel(252)).toBe('Lava floods: Siberian Traps');
    expect(eruptionLabel(66)).toBe('Lava floods: Deccan Traps');
  });

  it('is null in quiet times and ignores faint glows', () => {
    expect(eruptionLabel(30)).toBeNull();
    // Just inside the easing: the level is below the caption threshold.
    expect(eruptionLabel(66 + 0.35 + 2.4)).toBeNull();
  });

  it('picks the stronger of two overlapping eruptions', () => {
    const two: Eruption[] = [
      { name: 'Weak', age: 100, span: 1, radius: 5, places: [{ lat: 0, lon: 0 }] },
      { name: 'Strong', age: 101.5, span: 1, radius: 5, places: [{ lat: 0, lon: 0 }] },
    ];
    expect(eruptionLabel(101.4, two)).toBe('Lava floods: Strong');
    expect(eruptionLabel(100.1, two)).toBe('Lava floods: Weak');
  });
});

describe('resolveSites', () => {
  it('gives each place on land its plate, a unit vector and the glow size', () => {
    const sites = resolveSites(() => 7);
    expect(sites).toHaveLength(ERUPTIONS.reduce((n, e) => n + e.places.length, 0));
    const first = sites[0]!;
    expect(first.plate).toBe(7);
    expect(Math.hypot(first.x, first.y, first.z)).toBeCloseTo(1, 6);
    expect(first.radius).toBe(ERUPTIONS[0]!.radius);
    expect(first.cosRadius).toBeCloseTo(Math.cos((first.radius * Math.PI) / 180), 8);
    expect(first.eruption).toBe(0);
    const [x, y, z] = lonLatToVec(ERUPTIONS[0]!.places[0]!.lon, ERUPTIONS[0]!.places[0]!.lat);
    expect([first.x, first.y, first.z]).toEqual([x, y, z]);
  });

  it('leaves out places that are not on land in the map', () => {
    const picked: number[] = [];
    const sites = resolveSites(() => (picked.push(1) % 2 === 0 ? 3 : null));
    expect(sites.length).toBeLessThan(picked.length);
    expect(sites.length).toBeGreaterThan(0);
    expect(resolveSites(() => null)).toEqual([]);
  });

  it('never returns more than the globe has room for', () => {
    const many: Eruption[] = [
      { name: 'Many', age: 10, span: 1, radius: 2, places: Array.from({ length: 40 }, (_, i) => ({ lat: i, lon: i })) },
      { name: 'More', age: 20, span: 1, radius: 2, places: [{ lat: 1, lon: 1 }] },
    ];
    expect(resolveSites(() => 0, many)).toHaveLength(MAX_SITES);
  });
});

describe('strongestSite', () => {
  const site = (eruption: number): Site => ({ x: 0, y: 0, z: 1, plate: 0, radius: 5, cosRadius: 0.99, eruption });

  it('is the site whose eruption glows most, if it glows enough', () => {
    const sites = [site(0), site(1), site(2)];
    expect(strongestSite(sites, [0.6, 0.9, 0.7])).toBe(sites[1]);
    expect(strongestSite(sites, [0.2, 0.4, 0.3])).toBeNull();
  });

  it('takes the first of two equally strong ones, and nothing when nothing erupts', () => {
    const sites = [site(0), site(1)];
    expect(strongestSite(sites, [0.8, 0.8])).toBe(sites[0]);
    expect(strongestSite([], [])).toBeNull();
    expect(strongestSite(sites, [])).toBeNull();
  });

  it('can be told how much glow is enough', () => {
    const sites = [site(0)];
    expect(strongestSite(sites, [0.3], 0.25)).toBe(sites[0]);
    expect(strongestSite(sites, [0.3], 0.35)).toBeNull();
  });

  it('turns to the Deccan Traps at their age and to nothing between eruptions', () => {
    const index = ERUPTIONS.findIndex((e) => e.name === 'Deccan Traps');
    const sites = resolveSites(() => 0).filter((candidate) => candidate.eruption === index);
    expect(sites.length).toBeGreaterThan(0);
    expect(strongestSite(sites, eruptionLevels(ERUPTIONS[index]!.age))).toBe(sites[0]);
    expect(strongestSite(sites, eruptionLevels(100))).toBeNull();
  });
});

describe('greenAt', () => {
  it('is bare before there were land plants and green once there were forests', () => {
    expect(greenAt(1000)).toBe(0);
    expect(greenAt(PLANTS_BEGIN)).toBe(0);
    expect(greenAt(FORESTS_BY)).toBe(1);
    expect(greenAt(0)).toBe(1);
  });

  it('turns green gradually, and never goes back', () => {
    let last = greenAt(PLANTS_BEGIN);
    for (let age = PLANTS_BEGIN; age >= FORESTS_BY; age -= 5) {
      const now = greenAt(age);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    expect(greenAt(415)).toBeGreaterThan(0);
    expect(greenAt(415)).toBeLessThan(1);
  });

  it('copes with a bad age', () => {
    expect(greenAt(Number.NaN)).toBe(1);
  });
});

describe('glacial deposits', () => {
  it('are two glaciations, oldest first, each with a name and a window', () => {
    expect(GLACIAL_DEPOSITS.map((g) => g.name)).toEqual(['Sturtian glaciation', 'Marinoan glaciation', 'Northern ice sheet']);
    const ages = GLACIAL_DEPOSITS.map((g) => g.age);
    expect([...ages].sort((a, b) => b - a)).toEqual(ages);
    for (const g of GLACIAL_DEPOSITS) {
      expect(g.span).toBeGreaterThan(0);
      expect(g.radius).toBeGreaterThan(0);
      expect(g.radius).toBeLessThanOrEqual(15);
      // The cold episodes sit inside the Cryogenian (about 720 to 635 million years ago); the ice sheet is recent.
      if (g.age > 100) {
        expect(g.age - g.span / 2).toBeGreaterThanOrEqual(633);
        expect(g.age + g.span / 2).toBeLessThanOrEqual(720);
      } else {
        expect(g.age + g.span / 2).toBeLessThanOrEqual(5);
      }
    }
  });

  it('have places on Earth, each with the name of the rock unit, and fit the globe', () => {
    let places = 0;
    for (const g of GLACIAL_DEPOSITS) {
      expect(g.places.length).toBeGreaterThan(0);
      for (const place of g.places) {
        expect(Math.abs(place.lat)).toBeLessThanOrEqual(90);
        expect(Math.abs(place.lon)).toBeLessThanOrEqual(180);
        expect(place.site.length).toBeGreaterThan(8);
        places += 1;
      }
    }
    expect(places).toBeLessThanOrEqual(MAX_SITES);
    // One list fits the globe on its own, and so does each of the two lists the globe is given.
    for (const g of GLACIAL_DEPOSITS) expect(g.places.length).toBeLessThanOrEqual(MAX_SITES);
  });

  it('name no countries in what people read', () => {
    const banned = /china|russia|india|brazil|canada|morocco|usa|united|namibia|south africa|ethiopia|greenland|scotland|norway|australia|oman|mauritania/i;
    for (const g of GLACIAL_DEPOSITS) expect(g.name).not.toMatch(banned);
    for (const episode of ICE_EPISODES) expect(episode.name).not.toMatch(banned);
  });

  it('do not repeat a rock unit', () => {
    const sites = GLACIAL_DEPOSITS.flatMap((g) => g.places.map((p) => p.site));
    expect(new Set(sites).size).toBe(sites.length);
  });
});

describe('glacialLevels', () => {
  const test: GlacialDeposits[] = [{ name: 'Test glaciation', age: 100, span: 20, radius: 5, places: [{ lat: 0, lon: 0, site: 'Test unit' }] }];

  it('is full across the whole window and nothing far from it', () => {
    expect(glacialLevels(100, test)[0]).toBe(1);
    expect(glacialLevels(91, test)[0]).toBe(1);
    expect(glacialLevels(110, test)[0]).toBe(1);
    expect(glacialLevels(80, test)[0]).toBe(0);
    expect(glacialLevels(130, test)[0]).toBe(0);
  });

  it('eases in and out over 4 million years by default, steadily', () => {
    expect(glacialLevels(112, test)[0]).toBeCloseTo(0.5, 5); // two of the four million years of ease
    let last = 1;
    for (let age = 110; age <= 114; age += 0.25) {
      const level = glacialLevels(age, test)[0]!;
      expect(level).toBeLessThanOrEqual(last);
      last = level;
    }
    expect(glacialLevels(114, test)[0]).toBe(0);
    expect(glacialLevels(86, test)[0]).toBe(0);
  });

  it('can be given a different ease', () => {
    expect(glacialLevels(115, test, 10)[0]).toBeCloseTo(0.5, 5);
    expect(glacialLevels(115, test, 1)[0]).toBe(0);
  });

  it('has a level for each glaciation, and shows each in its own time', () => {
    expect(glacialLevels(700)).toHaveLength(GLACIAL_DEPOSITS.length);
    expect([...glacialLevels(700)]).toEqual([1, 0, 0]); // Sturtian
    expect([...glacialLevels(640)]).toEqual([0, 1, 0]); // Marinoan
    expect([...glacialLevels(100)]).toEqual([0, 0, 0]);
    expect([...glacialLevels(1)]).toEqual([0, 0, 1]); // the northern ice sheet, today
    expect(glacialLevels(0)[2]).toBe(1);
    expect(glacialLevels(20)[2]).toBe(0);
    expect(glacialLevels(655)[0]).toBeLessThan(1); // between the two, both are easing off
    expect(glacialLevels(655)[1]).toBeLessThan(1);
  });
});

describe('resolveSites for the glacial deposits', () => {
  it('gives every place its plate and the index of its glaciation', () => {
    const sites = resolveSites(() => 3, GLACIAL_DEPOSITS);
    const total = GLACIAL_DEPOSITS.reduce((n, g) => n + g.places.length, 0);
    expect(sites).toHaveLength(total);
    expect(sites.every((site) => site.plate === 3)).toBe(true);
    expect(sites.filter((site) => site.eruption === 0)).toHaveLength(GLACIAL_DEPOSITS[0]!.places.length);
    expect(sites.filter((site) => site.eruption === 1)).toHaveLength(GLACIAL_DEPOSITS[1]!.places.length);
    expect(sites[0]!.radius).toBe(GLACIAL_DEPOSITS[0]!.radius);
    expect(sites[0]!.cosRadius).toBeCloseTo(Math.cos((GLACIAL_DEPOSITS[0]!.radius * Math.PI) / 180), 10);
  });

  it('leaves out a place that is not on land in the map', () => {
    const first = lonLatToVec(GLACIAL_DEPOSITS[0]!.places[0]!.lon, GLACIAL_DEPOSITS[0]!.places[0]!.lat);
    const sites = resolveSites((point) => (point[0] === first[0] && point[2] === first[2] ? null : 0), GLACIAL_DEPOSITS);
    expect(sites).toHaveLength(GLACIAL_DEPOSITS.reduce((n, g) => n + g.places.length, 0) - 1);
  });

  it('works with the strongest-site helper: the view can turn to a glaciation too', () => {
    const sites = resolveSites(() => 0, GLACIAL_DEPOSITS);
    expect(strongestSite(sites, glacialLevels(700))?.eruption).toBe(0);
    expect(strongestSite(sites, glacialLevels(640))?.eruption).toBe(1);
    expect(strongestSite(sites, glacialLevels(100))).toBeNull();
  });
});

describe('levels without allocating', () => {
  it('fill the array they are given when it is the right size, and return that same array', () => {
    const buffer = new Float32Array(ERUPTIONS.length);
    const out = eruptionLevels(ERUPTIONS[0]!.age, ERUPTIONS, buffer);
    expect(out).toBe(buffer);
    expect([...buffer]).toEqual([...eruptionLevels(ERUPTIONS[0]!.age)]);
    expect(buffer[0]).toBe(1);
    // Reusing it for another age overwrites, it does not add up.
    eruptionLevels(100, ERUPTIONS, buffer);
    expect([...buffer].every((level) => level === 0)).toBe(true);

    const ice = new Float32Array(GLACIAL_DEPOSITS.length);
    expect(glacialLevels(700, GLACIAL_DEPOSITS, GLACIAL_EASE, ice)).toBe(ice);
    expect([...ice]).toEqual([1, 0, 0]);
  });

  it('make a new array if the one given is the wrong size', () => {
    const wrong = new Float32Array(1);
    const out = eruptionLevels(66, ERUPTIONS, wrong);
    expect(out).not.toBe(wrong);
    expect(out).toHaveLength(ERUPTIONS.length);
  });

  it('show nothing at an age that is not a number, instead of NaN', () => {
    expect([...eruptionLevels(Number.NaN)].every((level) => level === 0)).toBe(true);
    expect([...glacialLevels(Number.POSITIVE_INFINITY)].every((level) => level === 0)).toBe(true);
  });

  it('give the ice lines of today for an age that is not a number', () => {
    expect(iceAt(Number.NaN)).toEqual(iceAt(0));
  });
});
