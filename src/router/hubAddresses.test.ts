// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import router from './index';

/** `openUrl` of GET /api/shares/incoming: canvas-server-back/src/shares/open-url.util.ts. */
const HUB_ADDRESSES: Array<[string, string]> = [
  ['/canvas/id-1', 'canvas'],
  ['/docs/id-1', 'text-document'],
  ['/edit/html/id-1', 'html-document'],
  ['/templates/id-1', 'interactive-template'],
  ['/files/id-1', 'folder'],
  ['/dashboard?file=id-1', 'file'],
  ['/spaces/id-1', 'space'],
  ['/s/tok-1', 'by link'],
  ['/w/tok-1', 'wishlist by link'],
];

describe('addresses the hub gives for shared objects', () => {
  it.each(HUB_ADDRESSES)('%s has a screen (%s)', (address) => {
    expect(router.resolve(address).matched).not.toHaveLength(0);
  });
});
