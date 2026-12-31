import { CONFIDENCE_LIMIT, MOMENTS, type QuickPick } from '../content/events';
import { eruptionLabel, iceLabel } from '../core/climate';
import { eventAt, formatAge } from '../core/events';
import type { Lifecycle } from '../core/lifecycle';
import type { Speed } from '../core/pacing';
import type { Player, PlayerSnapshot } from '../core/player';
import { el } from './dom';

export interface ControlsOptions {
  minStart: number;
  maxStart: number;
  picks?: readonly QuickPick[];
  /** Called when the person shows or hides today's coastlines. */
  onGhostChange?: (visible: boolean) => void;
  /** Called when the person asks to zoom out to the solar system or come back to Earth. */
  onSpaceToggle?: () => void;
  /** Called when the person turns the terrain, or the ice and volcanoes, on or off. */
  onLayersChange?: (layers: LayerState) => void;
  /** The "follow land" panel, shown as the first row of the controls. */
  follow?: HTMLElement;
}

/** Which extra layers of the picture are on. */
export interface LayerState {
  relief: boolean;
  climate: boolean;
}

const SPEEDS: ReadonlyArray<{ id: Speed; label: string; hint: string }> = [
  { id: 'calm', label: 'Calm', hint: 'Slow and relaxed' },
  { id: 'normal', label: 'Normal', hint: 'A good pace' },
  { id: 'fast', label: 'Fast', hint: 'Quick overview' },
];

const PLAY_LABEL: Record<PlayerSnapshot['state'], string> = {
  idle: 'Play',
  playing: 'Pause',
  paused: 'Resume',
  finished: 'Replay',
};

/**
 * Builds the on-screen controls and keeps them in step with the player.
 * Everything it registers is released through `lifecycle`.
 */
export interface ControlsHandle {
  /** Show whether the wide view is on. Does not call onSpaceToggle. */
  setInSpace(inSpace: boolean): void;
}

export function mountControls(root: HTMLElement, player: Player, lifecycle: Lifecycle, options: ControlsOptions): ControlsHandle {
  const picks = options.picks ?? MOMENTS;

  const ageText = el('div', { class: 'age', 'aria-live': 'off' });
  const titleText = el('div', { class: 'event-title' });
  const captionText = el('p', { class: 'event-caption' });
  const climateTags = el('div', { class: 'climate-tags' });
  const caution = el('p', { class: 'caution', hidden: true }, 'Less certain: scientists are still working out this part of the map.');
  const readout = el('section', { class: 'readout', 'aria-live': 'polite' }, ageText, titleText, captionText, climateTags, caution);

  // Moments: a row of titles to jump to. Choosing one shows the Earth as it was then, ready to play forward.
  const chipButtons = picks.map((pick) => {
    const button = el('button', { type: 'button', class: 'chip', 'data-age': pick.age }, pick.label);
    lifecycle.listen(button, 'click', () => player.setStart(pick.age));
    return { pick, button };
  });
  const chipScroller = el('div', { class: 'chips', role: 'group', 'aria-label': 'Moments in the history of the Earth' }, ...chipButtons.map((c) => c.button));
  const scrollChips = (direction: 1 | -1) => chipScroller.scrollBy?.({ left: direction * Math.max(chipScroller.clientWidth * 0.8, 160), behavior: 'smooth' });
  const chipPrev = el('button', { type: 'button', class: 'chip-arrow', 'aria-label': 'Later moments' }, '‹');
  const chipNext = el('button', { type: 'button', class: 'chip-arrow', 'aria-label': 'Earlier moments' }, '›');
  lifecycle.listen(chipPrev, 'click', () => scrollChips(-1));
  lifecycle.listen(chipNext, 'click', () => scrollChips(1));

  const slider = el('input', {
    type: 'range',
    id: 'start',
    class: 'slider',
    min: options.minStart,
    max: options.maxStart,
    step: 1,
    value: 250,
    'aria-label': 'Start from how long ago',
  });
  const startLabel = el('output', { class: 'start-label', for: 'start' });
  lifecycle.listen(slider, 'input', () => player.setStart(Number(slider.value)));

  const speedButtons = SPEEDS.map((speed) => {
    const button = el('button', { type: 'button', class: 'segment', role: 'radio', 'aria-checked': 'false', title: speed.hint }, speed.label);
    lifecycle.listen(button, 'click', () => player.setSpeed(speed.id));
    return { speed, button };
  });

  const playButton = el('button', { type: 'button', class: 'play' });
  lifecycle.listen(playButton, 'click', () => player.toggle());

  const progressFill = el('div', { class: 'progress-fill' });
  const progress = el(
    'div',
    { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Trip progress' },
    progressFill,
  );
  const progressFrom = el('span', { class: 'progress-from' });

  // Layers: the ground can be raised, and the ice and volcanoes switched off, to see the plain map.
  const layers: LayerState = { relief: true, climate: true };
  let lastTags = '';
  const layerButton = (key: keyof LayerState, label: string, hint: string) => {
    const button = el('button', { type: 'button', class: 'layer-toggle', 'data-layer': key, 'aria-pressed': 'true', title: hint }, label);
    lifecycle.listen(button, 'click', () => {
      layers[key] = !layers[key];
      button.setAttribute('aria-pressed', String(layers[key]));
      options.onLayersChange?.({ ...layers });
      // The tags follow the ice and volcanoes.
      lastTags = '\u0000';
      render(player.snapshot());
    });
    return button;
  };
  const layerRow = el(
    'div',
    { class: 'row layers' },
    el('span', { class: 'label' }, 'Layers'),
    el(
      'div',
      { class: 'chips', role: 'group', 'aria-label': 'Layers' },
      layerButton('relief', 'Terrain', "Raise the land where today's mountains are. Older times are softer, because ancient mountains are not known."),
      layerButton('climate', 'Ice & lava', 'Show ice sheets and the great lava floods, where there is evidence for them'),
    ),
  );

  const hideButton = el('button', { type: 'button', class: 'panel-toggle', 'aria-expanded': 'true', 'aria-controls': 'drift-panel-body' });
  // When the panel is tucked away, this small button keeps play and pause within reach.
  const miniPlay = el('button', { type: 'button', class: 'mini-play' });
  lifecycle.listen(miniPlay, 'click', () => player.toggle());
  const header = el('div', { class: 'panel-header' }, el('span', { class: 'panel-title' }, 'Controls'), miniPlay, hideButton);
  const body = el(
    'div',
    { class: 'panel-body', id: 'drift-panel-body' },
    options.follow ? el('div', { class: 'row follow-row' }, options.follow) : null,
    el('div', { class: 'moments' }, el('span', { class: 'label' }, 'Moments'), el('div', { class: 'moments-row' }, chipPrev, chipScroller, chipNext)),
    el('div', { class: 'row slider-row' }, slider, startLabel),
    el(
      'div',
      { class: 'row actions' },
      el('div', { class: 'speed' }, el('span', { class: 'label' }, 'Speed'), el('div', { class: 'segments', role: 'radiogroup', 'aria-label': 'Speed' }, ...speedButtons.map((s) => s.button))),
      playButton,
    ),
    el('div', { class: 'progress-wrap' }, progressFrom, progress, el('span', { class: 'progress-to' }, 'Today')),
    layerRow,
  );
  const panel = el('section', { class: 'panel' }, header, body);

  const setCollapsed = (collapsed: boolean) => {
    panel.classList.toggle('collapsed', collapsed);
    body.hidden = collapsed;
    hideButton.setAttribute('aria-expanded', String(!collapsed));
    hideButton.setAttribute('aria-label', collapsed ? 'Show the controls' : 'Hide the controls');
  };
  setCollapsed(false);
  lifecycle.listen(hideButton, 'click', () => setCollapsed(!body.hidden));

  let ghostOn = false;
  const ghostToggle = el('button', { type: 'button', class: 'ghost-toggle', 'aria-pressed': 'false', title: "Show today's coastlines as a faint outline" }, "Today's coastlines");
  const spaceToggle = el('button', { type: 'button', class: 'ghost-toggle space-toggle', 'aria-pressed': 'false' }, 'Zoom out');
  lifecycle.listen(spaceToggle, 'click', () => options.onSpaceToggle?.());
  const toolbar = el('div', { class: 'toolbar' }, spaceToggle, ghostToggle);
  lifecycle.listen(ghostToggle, 'click', () => {
    ghostOn = !ghostOn;
    ghostToggle.setAttribute('aria-pressed', String(ghostOn));
    options.onGhostChange?.(ghostOn);
  });

  root.append(readout, panel, toolbar);
  lifecycle.add(() => {
    readout.remove();
    panel.remove();
    toolbar.remove();
  });

  // Space toggles playback unless the person is using a control that already handles it.
  lifecycle.listen(document, 'keydown', (event: KeyboardEvent) => {
    if (event.code !== 'Space' || event.repeat) return;
    const target = event.target as HTMLElement | null;
    if (target && ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
    event.preventDefault();
    player.toggle();
  });

  let lastEventTitle: string | null = '';

  const render = (snap: PlayerSnapshot) => {
    ageText.textContent = formatAge(snap.age);
    const event = eventAt(snap.age);
    const title = event?.title ?? null;
    if (title !== lastEventTitle) {
      lastEventTitle = title;
      titleText.textContent = title ?? '';
      captionText.textContent = event?.caption ?? '';
      readout.classList.toggle('has-event', event !== null);
    }
    caution.hidden = snap.age <= CONFIDENCE_LIMIT;
    const tags = layers.climate ? [iceLabel(snap.age), eruptionLabel(snap.age)].filter((t): t is string => t !== null) : [];
    const tagKey = tags.join('|');
    if (tagKey !== lastTags) {
      lastTags = tagKey;
      climateTags.replaceChildren(...tags.map((tag) => el('span', { class: 'climate-tag' }, tag)));
    }

    slider.value = String(snap.startAge);
    slider.style.setProperty('--fill', `${((snap.startAge - options.minStart) / Math.max(options.maxStart - options.minStart, 1)) * 100}%`);
    slider.setAttribute('aria-valuetext', formatAge(snap.startAge));
    startLabel.textContent = formatAge(snap.startAge);
    progressFrom.textContent = formatAge(snap.startAge);
    const percent = Math.round(snap.progress * 1000) / 10;
    progressFill.style.width = `${percent}%`;
    progress.setAttribute('aria-valuenow', String(Math.round(percent)));

    for (const { speed, button } of speedButtons) button.setAttribute('aria-checked', String(speed.id === snap.speed));
    for (const { pick, button } of chipButtons) {
      const active = pick.age === snap.startAge;
      if (active && !button.classList.contains('active')) {
        // Bring the chosen moment into view inside the row (without scrolling the page).
        chipScroller.scrollTo?.({ left: button.offsetLeft - (chipScroller.clientWidth - button.offsetWidth) / 2, behavior: 'smooth' });
      }
      button.classList.toggle('active', active);
    }
    playButton.textContent = PLAY_LABEL[snap.state];
    miniPlay.dataset['state'] = snap.state;
    miniPlay.setAttribute('aria-label', PLAY_LABEL[snap.state]);
    playButton.dataset['state'] = snap.state;
    root.dataset['state'] = snap.state;
  };

  lifecycle.add(player.subscribe(render));
  render(player.snapshot());

  return {
    setInSpace(inSpace) {
      spaceToggle.setAttribute('aria-pressed', String(inSpace));
      spaceToggle.textContent = inSpace ? 'Back to Earth' : 'Zoom out';
      ghostToggle.hidden = inSpace;
      root.classList.toggle('in-space', inSpace);
    },
  };
}
