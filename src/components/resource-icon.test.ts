import { describe, expect, it } from 'vitest';
import { resourceIconKey } from './resource-icon';

describe('resourceIconKey', () => {
  it('gives wishlists their own icon, as a template type and as a drive kind', () => {
    expect(resourceIconKey('interactive-template', 'wishlist')).toBe('wishlist');
    expect(resourceIconKey('wishlist')).toBe('wishlist');
  });

  it('keeps the existing template icons', () => {
    expect(resourceIconKey('interactive-template', 'trello-board')).toBe('board');
    expect(resourceIconKey('interactive-template', 'dnd-character')).toBe('sheet');
    expect(resourceIconKey('interactive-template')).toBe('template');
  });
});
