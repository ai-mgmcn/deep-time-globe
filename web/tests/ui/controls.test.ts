import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOMENTS } from '../../src/content/events';
import { eruptionLabel, iceLabel } from '../../src/core/climate';
import { Lifecycle } from '../../src/core/lifecycle';
import { Journey } from '../../src/core/pacing';
import { Player } from '../../src/core/player';
import { mountControls, type ControlsOptions } from '../../src/ui/controls';
import { el } from '../../src/ui/dom';
import { trackListeners } from '../helpers';

const flat = new Float64Array(300).fill(1);

function setup(options: { onGhostChange?: (visible: boolean) => void; onLayersChange?: (layers: { relief: boolean; climate: boolean }) => void } = {}) {
  const root = el('div');
  document.body.append(root);
  const player = new Player((start, duration) => new Journey(start, duration, 5, flat), {
    startAge: 250,
    speed: 'normal',
    minStart: 10,
    maxStart: 1000,
  });
  const life = new Lifecycle();
  mountControls(root, player, life, { minStart: 10, maxStart: 1000, ...options });
  const q = <T extends Element>(selector: string) => root.querySelector(selector) as T;
  return { root, player, life, q };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('el', () => {
  it('builds elements with attributes and text, skipping empty values', () => {
    const node = el('a', { href: '#x', hidden: true, title: undefined, 'data-n': 3, off: false }, 'hi', null, undefined, false, el('b', {}, '<i>'));
    expect(node.outerHTML).toBe('<a href="#x" hidden="" data-n="3">hi<b>&lt;i&gt;</b></a>');
  });
});

describe('controls', () => {
  it('shows the current moment in plain words', () => {
    const { q } = setup();
    expect(q('.age').textContent).toBe('250 million years ago');
    expect(q('.event-title').textContent).toBe('Pangaea');
    expect(q('.event-caption').textContent).toContain('one vast continent');
    expect(q('.play').textContent).toBe('Play');
    expect(q<HTMLInputElement>('.slider').value).toBe('250');
    expect(q<HTMLInputElement>('.slider').id).toBe('start');
    expect(q<HTMLInputElement>('.slider').step).toBe('1');
    expect(q('.start-label').textContent).toBe('250 million years ago');
    expect(q('.caution').hasAttribute('hidden')).toBe(true);
  });

  it('a moment jumps to that time and waits for Play', () => {
    const { q, player } = setup();
    const chips = [...document.querySelectorAll<HTMLButtonElement>('.chip')];
    expect(chips.map((c) => c.textContent)).toEqual(MOMENTS.map((m) => m.label));
    const snowball = chips.find((c) => c.textContent === 'Snowball Earth')!;
    const pangaea = chips.find((c) => c.textContent === 'Pangaea')!;
    snowball.click();
    expect(player.snapshot()).toMatchObject({ startAge: 700, state: 'idle' });
    expect(q('.age').textContent).toBe('700 million years ago');
    expect(q('.event-title').textContent).toBe('Snowball Earth');
    expect(snowball.classList.contains('active')).toBe(true);
    expect(pangaea.classList.contains('active')).toBe(false);
  });

  it('keeps the chosen moment in view and the arrows scroll the row', () => {
    const { root, q } = setup();
    const row = q<HTMLElement>('.moments .chips');
    const scrollTo = vi.fn();
    const scrollBy = vi.fn();
    row.scrollTo = scrollTo as unknown as typeof row.scrollTo;
    row.scrollBy = scrollBy as unknown as typeof row.scrollBy;
    [...root.querySelectorAll<HTMLButtonElement>('.chip')].find((c) => c.textContent === 'Snowball Earth')!.click();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    q<HTMLButtonElement>('[aria-label="Earlier moments"]').click();
    q<HTMLButtonElement>('[aria-label="Later moments"]').click();
    expect(scrollBy.mock.calls.map((c) => Math.sign((c[0] as { left: number }).left))).toEqual([1, -1]);
  });

  it('still works where elements cannot scroll', () => {
    const { root, q } = setup();
    const row = q<HTMLElement>('.moments .chips');
    Object.defineProperty(row, 'scrollTo', { value: undefined });
    Object.defineProperty(row, 'scrollBy', { value: undefined });
    expect(() => {
      [...root.querySelectorAll<HTMLButtonElement>('.chip')][0]!.click();
      q<HTMLButtonElement>('[aria-label="Later moments"]').click();
    }).not.toThrow();
  });

  it('the slider sets the start without playing', () => {
    const { q, player } = setup();
    const slider = q<HTMLInputElement>('.slider');
    slider.value = '120';
    slider.dispatchEvent(new Event('input'));
    expect(player.snapshot()).toMatchObject({ startAge: 120, state: 'idle', age: 120 });
    expect(q('.age').textContent).toBe('120 million years ago');
    expect(slider.getAttribute('aria-valuetext')).toBe('120 million years ago');
  });

  it('speed buttons act like a radio group', () => {
    const { player } = setup();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.segment')];
    expect(buttons.map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    buttons[2]!.click();
    expect(player.snapshot().speed).toBe('fast');
    expect(buttons.map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
  });

  it('the main button plays, pauses, resumes and replays', () => {
    const { q, player } = setup();
    const play = q<HTMLButtonElement>('.play');
    play.click();
    expect(play.textContent).toBe('Pause');
    expect(play.dataset['state']).toBe('playing');
    play.click();
    expect(play.textContent).toBe('Resume');
    player.setStart(10);
    play.click();
    for (let i = 0; i < 700; i++) player.tick(0.02);
    expect(play.textContent).toBe('Replay');
    expect(q('.age').textContent).toBe('Today');
  });

  it('the space bar toggles playback, except while a control has focus', () => {
    const { player, q } = setup();
    const press = (target: EventTarget) => {
      const event = new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };
    const e = press(document.body);
    expect(e.defaultPrevented).toBe(true);
    expect(player.snapshot().state).toBe('playing');
    press(q('.slider'));
    press(q('.play'));
    expect(player.snapshot().state).toBe('playing');
    press(document);
    expect(player.snapshot().state).toBe('paused');
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', repeat: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
    expect(player.snapshot().state).toBe('paused');
  });

  it('warns when the map is a guess, and clears the caption between events', () => {
    const { q, player } = setup();
    player.setStart(800);
    expect(q('.caution').hasAttribute('hidden')).toBe(false);
    expect(q('.readout').classList.contains('has-event')).toBe(false);
    expect(q('.event-title').textContent).toBe('');
    player.setStart(540);
    expect(q('.caution').hasAttribute('hidden')).toBe(true);
    expect(q('.event-title').textContent).toBe('Early sea life');
    expect(q('.readout').classList.contains('has-event')).toBe(true);
  });

  it('shows trip progress and the two ends of the trip', () => {
    const { q, player } = setup();
    player.play();
    for (let i = 0; i < 400; i++) player.tick(0.02);
    expect((q('.progress-fill') as HTMLElement).style.width).not.toBe('0%');
    expect(Number(q('.progress').getAttribute('aria-valuenow'))).toBeGreaterThan(0);
    expect(q('.progress-from').textContent).toBe('250 million years ago');
    expect(q('.progress-to').textContent).toBe('Today');
  });

  it('the coastline toggle tells the caller and updates its state', () => {
    const onGhostChange = vi.fn();
    const { q } = setup({ onGhostChange });
    const toggle = q<HTMLButtonElement>('.ghost-toggle:not(.space-toggle)');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    expect(onGhostChange.mock.calls).toEqual([[true], [false]]);
  });

  it('works without a ghost callback', () => {
    const { q } = setup();
    expect(() => q<HTMLButtonElement>('.ghost-toggle:not(.space-toggle)').click()).not.toThrow();
  });

  it('can be given its own quick picks', () => {
    const root = el('div');
    const player = new Player((s, d) => new Journey(s, d, 5, flat), { startAge: 100, speed: 'calm', minStart: 10, maxStart: 500 });
    mountControls(root, player, new Lifecycle(), { minStart: 10, maxStart: 500, picks: [{ label: 'Only', age: 100 }] });
    expect(root.querySelectorAll('.chip')).toHaveLength(1);
    expect(root.querySelector('.chip')!.classList.contains('active')).toBe(true);
  });
});

describe('layers and climate tags', () => {
  function setupLayers() {
    const onLayersChange = vi.fn();
    const made = setup({ onLayersChange });
    const button = (layer: string) => made.q<HTMLButtonElement>(`[data-layer="${layer}"]`);
    const tags = () => [...made.root.querySelectorAll('.climate-tag')].map((t) => t.textContent);
    return { ...made, onLayersChange, button, tags };
  }

  it('has a switch for the terrain and one for ice and lava, both on, that are not counted as moments', () => {
    const { button, root } = setupLayers();
    expect(button('relief').textContent).toBe('Terrain');
    expect(button('climate').textContent).toBe('Ice & lava');
    expect(button('relief').getAttribute('aria-pressed')).toBe('true');
    expect(button('climate').getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.moments .chip')).toHaveLength(MOMENTS.length);
  });

  it('reports each switch and keeps the other one as it was', () => {
    const { button, onLayersChange } = setupLayers();
    button('relief').click();
    expect(button('relief').getAttribute('aria-pressed')).toBe('false');
    expect(onLayersChange).toHaveBeenLastCalledWith({ relief: false, climate: true });
    button('climate').click();
    expect(onLayersChange).toHaveBeenLastCalledWith({ relief: false, climate: false });
    button('relief').click();
    expect(onLayersChange).toHaveBeenLastCalledWith({ relief: true, climate: false });
    expect(onLayersChange).toHaveBeenCalledTimes(3);
  });

  it('works without anyone listening', () => {
    const { button } = setup() && { button: (layer: string) => document.querySelector<HTMLButtonElement>(`[data-layer="${layer}"]`)! };
    expect(() => button('relief').click()).not.toThrow();
  });

  it('names the ice age while it lasts', () => {
    const { player, tags } = setupLayers();
    player.setStart(300);
    expect(tags()).toEqual([iceLabel(300)]);
    expect(tags()[0]).toContain('Late Paleozoic');
  });

  it('names a lava flood while it lasts, next to the ice if there is some', () => {
    const { player, tags } = setupLayers();
    player.setStart(66);
    expect(tags()).toEqual([eruptionLabel(66)]);
    expect(tags()[0]).toContain('Deccan');
  });

  it('shows nothing in a warm, quiet time', () => {
    const { player, tags } = setupLayers();
    player.setStart(100);
    expect(tags()).toEqual([]);
  });

  it('hides the tags while ice and lava are switched off, and brings them back', () => {
    const { player, tags, button } = setupLayers();
    player.setStart(300);
    button('climate').click();
    expect(tags()).toEqual([]);
    button('climate').click();
    expect(tags()).toEqual([iceLabel(300)]);
  });

  it('keeps the tags when only the terrain is switched', () => {
    const { player, tags, button } = setupLayers();
    player.setStart(300);
    button('relief').click();
    expect(tags()).toEqual([iceLabel(300)]);
  });
});

describe('controls cleanup', () => {
  let tracker: ReturnType<typeof trackListeners>;
  beforeEach(() => {
    tracker = trackListeners();
  });
  afterEach(() => tracker.restore());

  it('removes its elements, listeners and player subscription', () => {
    const { root, player, life } = setup();
    const toggle = vi.spyOn(player, 'toggle');
    const chip = root.querySelector<HTMLButtonElement>('.chip')!;
    const play = root.querySelector<HTMLButtonElement>('.play')!;
    life.dispose();
    expect(root.children).toHaveLength(0);
    expect(tracker.leaked()).toEqual([]);
    play.click();
    chip.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    expect(toggle).not.toHaveBeenCalled();
    expect(player.snapshot().state).toBe('idle');
    const age = root.querySelector('.age');
    expect(age).toBeNull();
    player.setStart(300); // would throw or touch the DOM if the subscription were still alive
  });
});

function setupFull(options: Partial<ControlsOptions> = {}) {
  const root = el('div');
  document.body.append(root);
  const player = new Player((start, duration) => new Journey(start, duration, 5, flat), {
    startAge: 250,
    speed: 'normal',
    minStart: 10,
    maxStart: 1000,
  });
  const life = new Lifecycle();
  const handle = mountControls(root, player, life, { minStart: 10, maxStart: 1000, ...options });
  const q = <T extends Element>(selector: string) => root.querySelector(selector) as T;
  return { root, player, life, q, handle };
}

describe('controls: the follow panel row', () => {
  it('puts the follow panel first in the controls', () => {
    const follow = el('div', { class: 'my-follow' });
    const { q } = setupFull({ follow });
    const body = q<HTMLElement>('.panel-body');
    const [first, second] = [...body.children] as HTMLElement[];
    expect(first!.classList.contains('follow-row')).toBe(true);
    expect(first!.contains(follow)).toBe(true);
    expect(second!.querySelector('.chip')).not.toBeNull();
  });

  it('has no such row when nothing was given', () => {
    const { q } = setupFull();
    expect(q('.follow-row')).toBeNull();
    expect(q<HTMLElement>('.panel-body').firstElementChild!.querySelector('.chip')).not.toBeNull();
  });
});

describe('controls: tucking the panel away', () => {
  it('hides and shows the body with a labelled icon button', () => {
    const { q } = setupFull();
    const toggle = q<HTMLButtonElement>('.panel-toggle');
    const body = q<HTMLElement>('.panel-body');
    expect(toggle.textContent).toBe(''); // an icon, not words
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Hide the controls');
    expect(body.hidden).toBe(false);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Show the controls');
    expect(body.hidden).toBe(true);
    expect(q('.panel').classList.contains('collapsed')).toBe(true);
    toggle.click();
    expect(body.hidden).toBe(false);
    expect(q('.panel').classList.contains('collapsed')).toBe(false);
  });

  it('keeps play and pause within reach while tucked away', () => {
    const { q, player } = setupFull();
    const mini = q<HTMLButtonElement>('.mini-play');
    expect(mini.dataset['state']).toBe('idle');
    expect(mini.getAttribute('aria-label')).toBe('Play');
    mini.click();
    expect(player.snapshot().state).toBe('playing');
    expect(mini.dataset['state']).toBe('playing');
    expect(mini.getAttribute('aria-label')).toBe('Pause');
    mini.click();
    expect(mini.getAttribute('aria-label')).toBe('Resume');
  });
});

describe('controls: slider fill', () => {
  it('lights the part of the slider that is already chosen', () => {
    const { q, player } = setupFull();
    const slider = q<HTMLInputElement>('.slider');
    expect(parseFloat(slider.style.getPropertyValue('--fill'))).toBeCloseTo((240 / 990) * 100, 3);
    player.setStart(1000);
    expect(parseFloat(slider.style.getPropertyValue('--fill'))).toBeCloseTo(100, 3);
    player.setStart(10);
    expect(parseFloat(slider.style.getPropertyValue('--fill'))).toBeCloseTo(0, 3);
  });
});

describe('controls: the wide view switch', () => {
  it('asks the caller to switch views', () => {
    const onSpaceToggle = vi.fn();
    const { q } = setupFull({ onSpaceToggle });
    const toggle = q<HTMLButtonElement>('.space-toggle');
    expect(toggle.textContent).toBe('Zoom out');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    expect(onSpaceToggle).toHaveBeenCalledOnce();
    expect(toggle.getAttribute('aria-pressed')).toBe('false'); // the caller decides; the label follows setInSpace
  });

  it('shows which view is on, and hides the coastline outline in the wide view', () => {
    const { q, root, handle } = setupFull();
    const toggle = q<HTMLButtonElement>('.space-toggle');
    const ghost = q<HTMLButtonElement>('.ghost-toggle:not(.space-toggle)');
    handle.setInSpace(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.textContent).toBe('Back to Earth');
    expect(ghost.hidden).toBe(true);
    expect(root.classList.contains('in-space')).toBe(true);
    handle.setInSpace(false);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.textContent).toBe('Zoom out');
    expect(ghost.hidden).toBe(false);
    expect(root.classList.contains('in-space')).toBe(false);
  });

  it('works without a callback', () => {
    const { q } = setupFull();
    expect(() => q<HTMLButtonElement>('.space-toggle').click()).not.toThrow();
  });

  it('takes the toolbar and everything else away on dispose', () => {
    const { root, life, q } = setupFull({ follow: el('div') });
    expect(q('.toolbar')).not.toBeNull();
    life.dispose();
    expect(root.querySelector('.toolbar')).toBeNull();
    expect(root.children).toHaveLength(0);
  });
});
