/**
 * Ice and volcanoes: only things with real geological evidence. Ages are in million years ago (Ma).
 *
 * Checked on 2026-12-21 against Wikipedia's articles (a starting point, not the primary papers; the
 * numbers are rounded on purpose, and where sources disagree this file says so):
 *
 * ICE. Each stage gives, for each hemisphere, the latitude (degrees, 0-90) from which LAND is under ice;
 * 90 means no ice. The globe applies it as a simple latitude cut-off, so it shows where ice was, not its
 * exact shape. Between two stages the line moves in a straight line.
 *  - Antarctic ice: glaciation escalated at the Eocene-Oligocene boundary, about 34 Ma (ice first reached the
 *    sea); the East Antarctic ice sheet formed by about 28 Ma and was near its modern size by about 14 Ma.
 *    Earlier ice (45-60 Ma) was small and is not drawn. The Miocene warm spell (about 15 Ma) shrank the ice a
 *    little; that is left out.
 *  - Northern ice: "a single ice sheet first covered most of Greenland some 2.6 Ma" (formation 2.9-2.6 Ma).
 *    Greenland had smaller ice caps for at least 18 Ma; those are not drawn. A cut-off at 70 degrees north is
 *    a rough stand-in for today's Greenland and Arctic islands (it leaves the southern tip bare).
 *  - Late Paleozoic Ice Age: about 360-255 Ma overall; the ice age proper began 335-330 Ma, the most intense
 *    glaciation was late Gzhelian to early Sakmarian (about 300-290 Ma, "an exceptionally intense cooling
 *    event around 300 Ma"), a warmer interval came between (Kasimovian-Gzhelian), a big deglaciation in the late
 *    Sakmarian-Artinskian, and small regional ice (mostly alpine) lasted to about 255 Ma. Ice covered much of
 *    Gondwana (southern Africa, South America, Antarctica, India, Australia); the Sydney Basin lay at about
 *    60-70 degrees south in the Early-Middle Permian. Ice sheets in the north are debated and "very negligible
 *    in volume" at most, so the northern line stays at 90. The ice lines (50-70 degrees south) are our
 *    estimates from where the glaciated land lay; they are not measured values. tools/verify_model.py checks
 *    that the Sydney Basin (about 66 S at 280 Ma in the model) and the Karoo basin lie inside the drawn ice.
 *  - Late Ordovician: the Hirnantian glaciation (about 445-444 Ma; the page's own dates for the whole cold
 *    interval vary from 460 to 420 Ma). Gondwana lay at the South Pole; ice covered north Africa and Arabia
 *    (for example the Al Kufrah Basin), sites that were at "polar latitudes"; sea level fell by an estimated
 *    100 m; the ice retreated abruptly at the end of the Hirnantian. The ice line (about 52-72 degrees south)
 *    is again our estimate.
 *  - Cryogenian: no ice band is drawn (see GLACIAL DEPOSITS below). Hoffman et al. (2017, Science Advances 3,
 *    e1600983, Table 1; read in the PubMed Central copy, PMC5677351) date the Sturtian onset to 717.5-716.3 Ma and its
 *    end to 659.3-658.5 Ma, and the Marinoan onset loosely to 649.9-639.0 Ma and its end to 636.0-634.7 Ma. Wikipedia
 *    gives Sturtian 717-660 Ma and Marinoan 639-635 Ma (a 2025 date; its Cryogenian page says the Marinoan ended about
 *    632 Ma). We use the wide windows 717-659 Ma and 650-635 Ma. The article's own words: "grounded ice sheets reached
 *    sea level at all latitudes"; some deposits were within 10 degrees of the equator (the accuracy is questioned) and
 *    "no glacial deposits [are] constrained within 25 degrees of the equator" in another analysis. Whether the whole
 *    ocean froze or open water stayed near the equator is debated and the article says nothing that settles it, so
 *    the globe draws no ice line and no sea ice for these episodes. It marks the places where the ice left its
 *    mark instead.
 *  - The rest of the time is shown ice-free (greenhouse). Before about 540 Ma everything is much less certain.
 *
 * GLACIAL DEPOSITS (Cryogenian). Each marker sits on a present-day spot where glacial deposits (tillite,
 * diamictite, dropstones) of the named glaciation are known; the globe carries it on the plate that holds that spot
 * today, so it shows where the ice left evidence and where that land was then. `age` is the middle of the wide
 * window, `span` its length; `radius` is only a marker size, not the extent of the ice. Sources: the Hoffman et al.
 * (2017) review above, and Wikipedia's Snowball Earth, Cryogenian, Sturtian glaciation and Marinoan glaciation
 * articles (retrieved 2026-12-23). Coordinates are rounded to the region; the marker is much bigger than the error.
 *  Sturtian
 *  - Rapitan Group, Mackenzie Mountains (Yukon / Northwest Territories): glaciomarine diamictite with iron formation;
 *    "a subtropical paleolatitude for this location at the Sturtian glacial onset"; the Sturtian onset is dated in
 *    central Yukon at a paleolatitude of 21 +/- 3 N.
 *  - Chuos Formation, northern Otavi platform: the Sturtian glacial unit of the Otavi Group; Hoffman, Kaufman and
 *    Halverson (1998) describe the glaciations on "a Neoproterozoic tropical platform in Namibia" (title). The
 *    formation's own page could not be retrieved, so the name and the Sturtian age rest on that paper and on the
 *    review's Sturtian cap-carbonate references (Rasthof Formation, Otavi Group).
 *  - Pocatello Formation, Bannock Range (south-east Idaho): "Neoproterozoic (Sturtian) glaciogenic Pocatello
 *    Formation" (Fanning and Link 2004, title).
 *  - Ghubrah Formation, Jebel Akhdar: the "Ghubrah glaciation" (Brasier et al. 2000, title); the review gives a Sturtian
 *    date older than 713.7 Ma for Oman, and Wikipedia says the Oman record is constrained to 13 N.
 *  - Sturt Formation, Adelaide Superbasin: the type locality of the glaciation (Sturt Gorge).
 *  Marinoan
 *  - Elatina Formation, Flinders Ranges (South Australia): Mawson's original evidence, and the only deposit that
 *    Wikipedia's Snowball Earth article calls low-latitude with certainty; the periglacial sand sea there has paleolatitudes of 7-14 degrees (Hoffman
 *    et al. 2017).
 *  - Ghaub Formation, northern Otavi platform: dated at 639.3 +/- 0.3 Ma by a tuff in it (Hoffman et al. 2017);
 *    tropical platform, as above.
 *  - Nantuo Formation, Yangtze block (south China; Guizhou): glacial diamictite; "late Cryogenian" (Zhang et al.
 *    2013, title). Its paleomagnetic latitude is about 33 N (Hoffman et al. 2017), which the review says "requires a
 *    different explanation" from the low latitudes of the ash layers: we keep it, flagged as a doubt.
 *  - Smalfjord Formation, Varanger Peninsula (northern Norway): Marinoan moraine (Hoffman et al. 2017).
 *  - Wilsonbreen Formation, Ny Friesland (Svalbard): Marinoan glacial and glaciolacustrine sequence (Hoffman et al.
 *    2017; Wikipedia).
 *  - Ice Brook Formation, Mackenzie Mountains: about 650 Ma, contemporaneous with the Marinoan (Wikipedia's
 *    Cryogenian article); the Marinoan record of the same region as the Rapitan Group.
 *  - Jbeliat Group, Taoudeni Basin (Mauritania): a glacial unit under a Marinoan cap dolostone; the review's
 *    figure puts the cap sections between "South China at 45 N" and "West Africa at 65 S".
 *  Left out on purpose (could not be supported from what we could read, or the glaciation is disputed): Port Askaig
 *  (Scotland and Ireland): its page correlates it with the Marinoan on one set of evidence and the Sturtian on
 *  another; Areyonga (central Australia), Fiq (Oman), Chang'an (south China) and Tiesi'ao were not mentioned in
 *  any source we could reach; Kaigas (about 750 Ma) is older than the Sturtian.
 *
 * VOLCANOES (large igneous provinces on land, each with radiometric ages). `age` is the middle of the main
 * eruption phase and `span` its length in Myr. Places are present-day coordinates of main outcrops; the
 * globe carries the glow on the plate that holds that spot today. `radius` is only a size for the glow.
 *  - Franklin: 719.9 +/- 0.2 and 718.6 +/- 0.3 Ma, over about 2 Myr; Victoria Island (Natkusiak basalts), the
 *    Canadian Arctic and the Coronation sills; it began shortly before the Sturtian glaciation (717 Ma).
 *  - Siberian Traps: eruptions at the Permian-Triassic boundary about 251.9 Ma; most basalt in about 1 Myr
 *    (about 2 Myr in all); Wikipedia gives about 7 million km2 of basalt today (other sources put the lava alone
 *    nearer 2 to 3 million km2, the rest being sills), on the Siberian Craton (67 N, 90 E). Only the glow's size depends on it.
 *  - Central Atlantic Magmatic Province (CAMP): last eruption 201.36 +/- 0.02 Ma; four pulses over about
 *    600,000 years; outcrops on four continents (north-west Africa, south-west Europe, north-east South America,
 *    south-east North America), about 11 million km2. Whether it caused the end-Triassic extinction directly is
 *    debated (some argue the Moroccan basalts came after it).
 *  - Karoo-Ferrar: about 183 Ma, just before Gondwana broke up; southern Africa and Antarctica; the Karoo
 *    activity as a whole is much longer, so the 1 Myr span is our estimate for the main burst.
 *  - Parana-Etendeka: flows about 136-132 Ma (the page also gives 138-128); eastern South America and
 *    south-west Africa; about 1-1.5 million km2.
 *  - North Atlantic Igneous Province: most active 60.5-54.5 Ma; east Greenland, the Hebrides, Antrim, the Faroes;
 *    at least 1.3 million km2.
 *  - Deccan Traps: about 66.3-65.6 Ma, over the Cretaceous-Paleogene boundary; about 1.5 million km2 of flows
 *    once, 500,000 km2 visible today; Western Ghats (18.9 N, 73.7 E).
 *  - Columbia River Basalts: Grande Ronde basalt 17-15.6 Ma (about 85% of the volume), most of the province
 *    17-14 Ma; Steens Mountain and the Grande Ronde canyon.
 *  Not used: Emeishan, Ethiopia-Yemen and the ocean plateaus, which have either no continental outcrop in our
 *  map or no room left in the shader's 16 places.
 */

export interface IceStage {
  /** Million years ago. */
  age: number;
  /** Latitude (degrees) from which land is under ice in the north; 90 means none. */
  north: number;
  /** The same for the south. */
  south: number;
}

/** Sorted by age, youngest first. Between two stages the ice line moves in a straight line. */
export const ICE_STAGES: readonly IceStage[] = [
  // Antarctica is all south of 63 degrees, so a line there covers exactly the continent. The north has no line:
  // the Greenland ice sheet is drawn as a patch (see GLACIAL_DEPOSITS), because land at the same latitudes
  // in Siberia, Alaska and Canada is not under ice.
  { age: 0, north: 90, south: 63 },
  { age: 28, north: 90, south: 63 },
  { age: 34, north: 90, south: 72 },
  { age: 36, north: 90, south: 90 },
  // Late Paleozoic Ice Age (only in the south)
  { age: 255, north: 90, south: 90 },
  { age: 265, north: 90, south: 72 },
  { age: 282, north: 90, south: 62 },
  { age: 290, north: 90, south: 52 },
  { age: 300, north: 90, south: 50 },
  { age: 306, north: 90, south: 64 },
  { age: 318, north: 90, south: 56 },
  { age: 330, north: 90, south: 68 },
  { age: 336, north: 90, south: 90 },
  // Late Ordovician glaciation (only in the south)
  // The Hirnantian glaciation, about 445.2 to 443.8 Ma, with a short rise and fall around it.
  { age: 441, north: 90, south: 90 },
  { age: 443.5, north: 90, south: 56 },
  { age: 445, north: 90, south: 52 },
  { age: 446.5, north: 90, south: 72 },
  { age: 448, north: 90, south: 90 },
  // Cryogenian: no ice band; see GLACIAL_DEPOSITS (whether the sea froze is debated)
  { age: 1000, north: 90, south: 90 },
];

export interface IceEpisode {
  /** The label shown while it lasts. */
  name: string;
  /** Older end, million years ago. */
  from: number;
  /** Younger end, million years ago. */
  to: number;
}

/** Labelled stretches of ice, for the caption. The first one that fits an age is used. */
export const ICE_EPISODES: readonly IceEpisode[] = [
  { name: 'Ice at both poles', from: 2.6, to: 0 },
  { name: 'Antarctic ice sheet', from: 36, to: 2.6 },
  { name: 'Ice age: Late Paleozoic', from: 336, to: 255 },
  { name: 'Ice age: Late Ordovician', from: 448, to: 441 },
  { name: 'Snowball Earth: Marinoan', from: 650, to: 635 },
  { name: 'Snowball Earth: Sturtian', from: 717, to: 659 },
];

export interface Eruption {
  /** A geological name, shown as "Lava floods: <name>". */
  name: string;
  /** Middle of the main eruption phase, million years ago. */
  age: number;
  /** How long the main phase lasted, million years. */
  span: number;
  /** Size of the glowing patch, degrees. */
  radius: number;
  /** Present-day places (degrees, east positive) of the main outcrops; each is on land today. */
  places: readonly { lat: number; lon: number }[];
}

/** Oldest first. At most 16 places in all (the globe's limit). */
export const ERUPTIONS: readonly Eruption[] = [
  {
    name: 'Franklin province',
    age: 719.2,
    span: 2,
    radius: 6,
    places: [
      { lat: 71.5, lon: -110 },
      { lat: 67.5, lon: -112 },
    ],
  },
  { name: 'Siberian Traps', age: 251.9, span: 1, radius: 11, places: [{ lat: 66, lon: 95 }] },
  {
    name: 'Central Atlantic province',
    age: 201.4,
    span: 0.6,
    radius: 6,
    places: [
      { lat: 40.8, lon: -74.3 },
      { lat: 31.5, lon: -6.5 },
      { lat: -3, lon: -56 },
    ],
  },
  {
    name: 'Karoo and Ferrar',
    age: 183,
    span: 1,
    radius: 7,
    places: [
      { lat: -29.5, lon: 28.8 },
      { lat: -77.5, lon: 161 },
    ],
  },
  {
    name: 'Paraná and Etendeka',
    age: 134,
    span: 4,
    radius: 5,
    places: [
      { lat: -24.5, lon: -52 },
      { lat: -20.5, lon: 14.3 },
    ],
  },
  { name: 'Deccan Traps', age: 66, span: 0.7, radius: 7, places: [{ lat: 19, lon: 74 }] },
  {
    name: 'North Atlantic province',
    age: 57.5,
    span: 6,
    radius: 4,
    places: [
      { lat: 68.5, lon: -32 },
      { lat: 57.3, lon: -6.3 },
    ],
  },
  { name: 'Columbia River Basalts', age: 16.3, span: 1.4, radius: 3, places: [{ lat: 45.5, lon: -118 }] },
];

export interface GlacialDeposits {
  /** The glaciation, for comments and tests. */
  name: string;
  /** Middle of the (wide) window of the glaciation, million years ago. */
  age: number;
  /** Length of that window, million years. */
  span: number;
  /** Size of the marker, degrees. A marker, not the extent of the ice. */
  radius: number;
  /** Present-day places (degrees, east positive) of well-known deposits; each is on land today. `site` names the unit. */
  places: readonly { lat: number; lon: number; site: string }[];
}

/** Oldest first. At most 16 places in all (the globe's limit). */
export const GLACIAL_DEPOSITS: readonly GlacialDeposits[] = [
  {
    name: 'Sturtian glaciation',
    age: 688, // 717-659 Ma
    span: 58,
    radius: 7,
    places: [
      { lat: 64.8, lon: -131, site: 'Rapitan Group, Mackenzie Mountains' },
      { lat: -19.5, lon: 17, site: 'Chuos Formation, Otavi platform' },
      { lat: 42.6, lon: -112.3, site: 'Pocatello Formation, Bannock Range' },
      { lat: 23.2, lon: 57.5, site: 'Ghubrah Formation, Jebel Akhdar' },
      { lat: -32, lon: 138.8, site: 'Sturt Formation, Adelaide Superbasin' },
    ],
  },
  {
    name: 'Marinoan glaciation',
    age: 642.5, // 650-635 Ma
    span: 15,
    radius: 7,
    places: [
      { lat: -31.4, lon: 138.6, site: 'Elatina Formation, Flinders Ranges' },
      { lat: -19.4, lon: 17.5, site: 'Ghaub Formation, Otavi platform' },
      { lat: 27.7, lon: 108.6, site: 'Nantuo Formation, Yangtze block' },
      { lat: 70.2, lon: 29.5, site: 'Smalfjord Formation, Varanger Peninsula' },
      { lat: 79.3, lon: 17, site: 'Wilsonbreen Formation, Ny Friesland' },
      { lat: 65, lon: -129.5, site: 'Ice Brook Formation, Mackenzie Mountains' },
      { lat: 20.6, lon: -13, site: 'Jbeliat Group, Taoudeni Basin' },
    ],
  },
  {
    // Not a deposit but a living ice sheet. Greenland has been under a large ice sheet for about the last 3 million
    // years (northern ice sheets grew from about 2.7 Ma; ice in the mountains was there some millions of years
    // earlier, which the 4 Myr easing in glacialLevels roughly shows). Drawn as a patch over Greenland rather than
    // as a line of latitude, because land at the same latitudes in Siberia, Alaska and Canada is not under ice.
    name: 'Northern ice sheet',
    age: 1.5,
    span: 3,
    radius: 13,
    places: [{ lat: 72, lon: -40, site: 'Greenland ice sheet, centre' }],
  },
];
