import type { SpotInfo } from '../core/trackingText';
import { el } from './dom';

export interface FollowPanelHandlers {
  /** Stop following one spot. */
  onRemove(id: number): void;
  /** Stop following everything. */
  onClear(): void;
}

export interface FollowPanel {
  /** The panel itself. The owner puts it on the page; it goes away with its parent. */
  element: HTMLElement;
  /** Shows the followed spots. Only touches the page when something changed. */
  show(items: readonly SpotInfo[]): void;
}

/**
 * "Follow land": a hint to tap the globe, and below it one line per followed spot with a button
 * to let it go. Spots have numbers, never names.
 */
export function createFollowPanel(handlers: FollowPanelHandlers): FollowPanel {
  const hint = el('p', { class: 'follow-hint' }, 'Tap the land on the globe to follow it. Tap more places to follow many at once.');
  const count = el('span', { class: 'follow-count' });
  const clear = el('button', { type: 'button', class: 'follow-clear' }, 'Clear all');
  clear.addEventListener('click', () => handlers.onClear());
  const head = el('div', { class: 'follow-head', hidden: true }, count, clear);
  const list = el('ul', { class: 'follow-list', 'aria-label': 'Followed land' });
  const note = el('p', { class: 'follow-note', hidden: true }, 'Glowing land moves together as one piece. It may have been under the sea at the time.');
  const element = el('div', { class: 'follow' }, hint, head, list, note);

  let last = '';
  return {
    element,
    show(items) {
      const key = items.map((i) => `${i.id}|${i.where}|${i.moved}`).join('\n');
      if (key === last) return;
      last = key;
      const some = items.length > 0;
      hint.hidden = some;
      head.hidden = !some;
      note.hidden = !some;
      count.textContent = items.length === 1 ? 'Following 1 piece of land' : `Following ${items.length} pieces of land`;
      list.replaceChildren(
        ...items.map((item) => {
          const remove = el('button', { type: 'button', class: 'follow-remove', 'aria-label': `Stop following ${item.label}` }, '×');
          remove.addEventListener('click', () => handlers.onRemove(item.id));
          return el(
            'li',
            { class: 'follow-item' },
            el('span', { class: 'follow-dot', 'aria-hidden': 'true' }),
            el('div', { class: 'follow-text' }, el('span', { class: 'follow-label' }, item.label), el('span', { class: 'follow-where' }, item.where), item.moved ? el('span', { class: 'follow-moved' }, item.moved) : null),
            remove,
          );
        }),
      );
    },
  };
}
