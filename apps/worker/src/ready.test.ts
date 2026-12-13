import { describe, expect, it } from 'vitest';
import { readyMessage } from './ready.js';

describe('readyMessage', () => {
  it('says when there are no queues', () => {
    expect(readyMessage([])).toBe('worker ready (no queues yet)');
  });

  it('lists the queues', () => {
    expect(readyMessage(['fast', 'convert'])).toBe('worker ready: fast, convert');
  });
});
