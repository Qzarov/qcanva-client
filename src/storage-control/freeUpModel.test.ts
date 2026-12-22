import { describe, expect, it } from 'vitest';
import type { DriveFreeUpPreview } from '../api/drive';
import { canOfferFreeUp, freeUpPlan, previewStale, previewStamp } from './freeUpModel';
import type { Place, StorageRow } from './model';

const preview = (over: Partial<DriveFreeUpPreview> = {}): DriveFreeUpPreview => ({
  files: 10, bytes: 1000, freeableFiles: 10, freeableBytes: 1000, lastCopyFiles: 0, lastCopyBytes: 0,
  belowRequiredAfterFiles: 0, requiredCopies: 1, receivers: [], ...over,
});
const place = (over: Partial<Place> = {}): Place => ({ mode: 'full', haveFiles: 10, haveBytes: 1000, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const row = (over: Partial<StorageRow> = {}): StorageRow => ({
  id: 'folder:docs', kind: 'folder', name: 'Documents', ownerName: null, files: 10, bytes: 1000, unsafe: false,
  places: { hub: place({ mode: null }), pc: place() }, ...over,
});

describe('freeUpPlan', () => {
  it('frees now when nothing is a last copy and nothing drops below the required number', () => {
    expect(freeUpPlan(preview())).toEqual({ canFreeNow: true, needsReceiver: false, blockedByRequired: false });
  });
  it('a last copy needs a receiver', () => {
    expect(freeUpPlan(preview({ lastCopyFiles: 1, freeableFiles: 9 }))).toEqual({ canFreeNow: false, needsReceiver: true, blockedByRequired: false });
  });
  it('too few copies after freeing blocks by the folder rule', () => {
    expect(freeUpPlan(preview({ belowRequiredAfterFiles: 2 }))).toEqual({ canFreeNow: false, needsReceiver: true, blockedByRequired: true });
  });
  it('nothing freeable is not «free now»', () => {
    expect(freeUpPlan(preview({ freeableFiles: 0, freeableBytes: 0 })).canFreeNow).toBe(false);
  });
});

describe('canOfferFreeUp', () => {
  it('only a folder kept in full on a device', () => {
    expect(canOfferFreeUp(row(), 'pc')).toBe(true);
    expect(canOfferFreeUp(row(), 'hub')).toBe(false);
    expect(canOfferFreeUp(row({ kind: 'album' }), 'pc')).toBe(false);
    expect(canOfferFreeUp(row({ places: { pc: place({ mode: 'on_demand' }) } }), 'pc')).toBe(false);
    expect(canOfferFreeUp(row({ places: { pc: place({ haveFiles: 0 }) } }), 'pc')).toBe(false);
    expect(canOfferFreeUp(row({ places: { pc: place({ known: false }) } }), 'pc')).toBe(false);
  });
});

describe('preview freshness', () => {
  it('is stale after 60 s or after a change of this row, not after an equal refresh', () => {
    const at = { at: 1000, stamp: previewStamp(row()) };
    expect(previewStale(at, previewStamp(row()), 61_000)).toBe(false);
    expect(previewStale(at, previewStamp(row()), 61_001)).toBe(true);
    expect(previewStale(at, previewStamp(row({ places: { hub: place({ mode: null }), pc: place({ haveFiles: 9 }) } })), 2000)).toBe(true);
  });
});
