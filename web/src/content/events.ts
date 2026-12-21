/**
 * Plain-language moments in Earth's history. All ages are rough and in million years ago.
 * `slow` marks the moments the animation lingers on.
 *
 * Checked against Wikipedia's articles on 2026-12-21 (a starting point, not a primary source;
 * the wording is deliberately loose because scientists still argue about these dates):
 *  - India meets Asia: first contact about 55-60 Ma, sea between them closed by about 40 Ma.
 *  - The great split: Pangaea began to break apart about 175-180 Ma (Early Jurassic).
 *  - Pangaea: assembled from about 335 Ma, complete around 250 Ma.
 *  - Early sea life: the Cambrian began 538.8 Ma; shelly animals appear just before and after.
 *  - A southern giant: Gondwana came together about 650-530 Ma.
 *  - Snowball Earth: Sturtian 717-660 Ma and Marinoan 650-635 Ma; whether ice reached the
 *    whole sea is still debated, so the caption says "may have".
 *  - Rodinia: assembled about 1260-900 Ma, broke up 750-633 Ma.
 */
export interface HistoryEvent {
  age: number;
  title: string;
  caption: string;
  slow: boolean;
}

export const EVENTS: readonly HistoryEvent[] = [
  { age: 0, title: 'Today', caption: 'Everything you know is still drifting, a few centimetres a year, about as fast as a fingernail grows.', slow: false },
  { age: 35, title: 'Antarctica goes it alone', caption: 'The last land bridges give way and Antarctica drifts alone to the pole. An ocean closes around it, and the ice begins to gather.', slow: false },
  { age: 55, title: 'India meets Asia', caption: 'After a voyage of more than 6,000 kilometres, India touches Asia. The meeting lifts the Himalayas, and it is still pushing.', slow: true },
  { age: 66, title: 'After the dinosaurs', caption: 'An asteroid ends the age of the dinosaurs. The continents below are already scattered, and slowly drifting toward the map we know.', slow: false },
  { age: 100, title: 'Dinosaur days', caption: 'The Atlantic is still a young, narrow sea. Warm shallow water laps the land, and dinosaurs walk shores far from where they are today.', slow: false },
  { age: 130, title: 'Two lands part', caption: 'Africa and South America, once one land, begin to part and the South Atlantic opens like a slow zip. Their coasts still fit like torn paper.', slow: true },
  { age: 180, title: 'The great split', caption: 'The giant supercontinent tears apart. A new ocean opens between North America and Africa, and the world begins to look more like ours.', slow: true },
  { age: 250, title: 'Pangaea', caption: 'Almost all land has gathered into one vast continent beneath one great ocean. Its coasts run almost from pole to pole.', slow: true },
  { age: 300, title: 'Forests that became coal', caption: 'Along the equator, endless swamp forests grow, sink and are buried. Hundreds of millions of years later we dig them up as coal.', slow: false },
  { age: 420, title: 'Plants step ashore', caption: 'Life creeps out of the sea. Small plants, and soon animals, take their first steps on land that has never known them.', slow: false },
  { age: 540, title: 'Early sea life', caption: 'In a geological blink, animals with shells, eyes and skeletons fill the seas. Life becomes a crowd.', slow: false },
  { age: 600, title: 'A southern giant', caption: 'Land in the far south slowly gathers into one giant continent, Gondwana, that will last for hundreds of millions of years.', slow: false },
  { age: 700, title: 'Snowball Earth', caption: 'Ice may have wrapped much of the planet, from the poles almost to the equator. Scientists still argue about how complete it was.', slow: false },
  { age: 900, title: 'A lost supercontinent', caption: 'Land is gathered into an earlier giant, Rodinia. No animal has ever seen it: it is a world of rock, sea and microbes.', slow: false },
  { age: 1000, title: 'The oldest map here', caption: 'This is as far back as our map goes. Details become educated guesses, read from faint magnetic traces in ancient rock.', slow: false },
];

/** Beyond this age the plate model is much less certain. */
export const CONFIDENCE_LIMIT = 540;

export interface QuickPick {
  label: string;
  age: number;
}

/** The moments someone can jump to: every event except today, nearest first. */
export const MOMENTS: readonly QuickPick[] = EVENTS.filter((event) => event.age >= 10).map((event) => ({ label: event.title, age: event.age }));
