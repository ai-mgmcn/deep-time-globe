import { describe, expect, it, vi } from 'vitest';
import type { SpotInfo } from '../../src/core/trackingText';
import { createFollowPanel } from '../../src/ui/followPanel';

const info = (id: number, moved = '2,900 km from where it is today'): SpotInfo => ({ id, label: `Spot ${id}`, where: 'About 15° north of the equator', moved });

function make() {
  const onRemove = vi.fn();
  const onClear = vi.fn();
  const panel = createFollowPanel({ onRemove, onClear });
  const q = <T extends HTMLElement = HTMLElement>(s: string) => panel.element.querySelector<T>(s)!;
  return { panel, onRemove, onClear, q };
}

describe('follow panel', () => {
  it('starts with a hint to tap the globe and nothing else', () => {
    const { panel, q } = make();
    expect(q('.follow-hint').hidden).toBe(false);
    expect(q('.follow-hint').textContent).toContain('Tap the land on the globe');
    expect(q('.follow-head').hidden).toBe(true);
    expect(q('.follow-note').hidden).toBe(true);
    expect(panel.element.querySelectorAll('.follow-item')).toHaveLength(0);
  });

  it('says how many pieces of land are followed, in the singular and the plural', () => {
    const { panel, q } = make();
    panel.show([info(1)]);
    expect(q('.follow-count').textContent).toBe('Following 1 piece of land');
    panel.show([info(1), info(2)]);
    expect(q('.follow-count').textContent).toBe('Following 2 pieces of land');
  });

  it('shows one line per spot with its number, where it was and how far that is from today', () => {
    const { panel, q } = make();
    panel.show([info(1), info(4)]);
    const items = panel.element.querySelectorAll('.follow-item');
    expect(items).toHaveLength(2);
    expect(items[0]!.querySelector('.follow-label')!.textContent).toBe('Spot 1');
    expect(items[1]!.querySelector('.follow-label')!.textContent).toBe('Spot 4');
    expect(items[0]!.querySelector('.follow-where')!.textContent).toBe('About 15° north of the equator');
    expect(items[0]!.querySelector('.follow-moved')!.textContent).toBe('2,900 km from where it is today');
    expect(q('.follow-hint').hidden).toBe(true);
    expect(q('.follow-head').hidden).toBe(false);
    expect(q('.follow-note').hidden).toBe(false);
  });

  it('leaves out the distance when there is none to tell', () => {
    const { panel } = make();
    panel.show([info(1, '')]);
    expect(panel.element.querySelector('.follow-moved')).toBeNull();
  });

  it('lets one spot go with its own button, which says which spot it is for', () => {
    const { panel, onRemove, onClear } = make();
    panel.show([info(1), info(2)]);
    const buttons = panel.element.querySelectorAll<HTMLButtonElement>('.follow-remove');
    expect(buttons[1]!.getAttribute('aria-label')).toBe('Stop following Spot 2');
    buttons[1]!.click();
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(2);
    expect(onClear).not.toHaveBeenCalled();
  });

  it('lets everything go with Clear all', () => {
    const { panel, onClear, onRemove } = make();
    panel.show([info(1)]);
    panel.element.querySelector<HTMLButtonElement>('.follow-clear')!.click();
    expect(onClear).toHaveBeenCalledOnce();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('goes back to the hint when nothing is followed any more', () => {
    const { panel, q } = make();
    panel.show([info(1)]);
    panel.show([]);
    expect(q('.follow-hint').hidden).toBe(false);
    expect(q('.follow-head').hidden).toBe(true);
    expect(q('.follow-note').hidden).toBe(true);
    expect(panel.element.querySelectorAll('.follow-item')).toHaveLength(0);
  });

  it('does not touch the page again for the same words', () => {
    const { panel } = make();
    panel.show([info(1)]);
    const item = panel.element.querySelector('.follow-item');
    panel.show([info(1)]);
    expect(panel.element.querySelector('.follow-item')).toBe(item);
    panel.show([{ ...info(1), where: 'About 3° south of the equator' }]);
    expect(panel.element.querySelector('.follow-item')).not.toBe(item);
    expect(panel.element.querySelector('.follow-where')!.textContent).toBe('About 3° south of the equator');
  });
});
