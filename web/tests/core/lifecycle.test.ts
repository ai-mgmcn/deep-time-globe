import { describe, expect, it, vi } from 'vitest';
import { Lifecycle } from '../../src/core/lifecycle';

describe('Lifecycle', () => {
  it('runs cleanups once, newest first', () => {
    const order: number[] = [];
    const life = new Lifecycle();
    life.add(() => order.push(1));
    life.add(() => order.push(2));
    life.add(() => order.push(3));
    expect(life.disposed).toBe(false);
    life.dispose();
    life.dispose();
    expect(order).toEqual([3, 2, 1]);
    expect(life.disposed).toBe(true);
  });

  it('runs a cleanup added after disposal immediately', () => {
    const life = new Lifecycle();
    life.dispose();
    const late = vi.fn();
    life.add(late);
    expect(late).toHaveBeenCalledOnce();
  });

  it('keeps going when a cleanup throws, then reports every failure', () => {
    const life = new Lifecycle();
    const ran = vi.fn();
    life.add(ran);
    life.add(() => {
      throw new Error('boom');
    });
    life.add(ran);
    expect(() => life.dispose()).toThrow(AggregateError);
    expect(ran).toHaveBeenCalledTimes(2);
  });

  it('removes the listeners it added', () => {
    const life = new Lifecycle();
    const button = document.createElement('button');
    const handler = vi.fn();
    life.listen(button, 'click', handler);
    button.click();
    life.dispose();
    button.click();
    expect(handler).toHaveBeenCalledOnce();
  });
});
