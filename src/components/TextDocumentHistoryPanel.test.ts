// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import TextDocumentHistoryPanel from './TextDocumentHistoryPanel.vue';

const labels = {
  title: 'History',
  loading: 'Loading',
  revision: 'Rev',
  empty: 'Empty',
  select: 'Select',
  snapshot: 'Snapshot',
  restore: 'Restore',
  restoring: 'Restoring',
};

describe('TextDocumentHistoryPanel', () => {
  it('sanitizes dangerous tags and inline styles from selected snapshot html', () => {
    const wrapper = mount(TextDocumentHistoryPanel, {
      props: {
        open: true,
        loading: false,
        items: [{ id: 'r1', revision: 1, createdAt: '2026-11-26T00:00:00Z' }],
        selected: {
          id: 'r1',
          revision: 1,
          html: '<p style="position:fixed" onclick="alert(1)">Hello <strong>world</strong></p><script>alert(1)</script><style>body{display:none}</style><iframe src="https://evil.tld"></iframe><form><input value="x"></form>',
        },
        canEdit: false,
        restoring: false,
        labels,
      },
      global: {
        stubs: {
          Teleport: true,
          UiCard: { template: '<div><slot /></div>' },
        },
      },
    });

    const preview = wrapper.find('.text-doc-history-preview');
    expect(preview.exists()).toBe(true);
    expect(preview.html()).toContain('<strong>world</strong>');
    expect(preview.html()).not.toContain('<script');
    expect(preview.html()).not.toContain('<style');
    expect(preview.html()).not.toContain('<iframe');
    expect(preview.html()).not.toContain('<form');
    expect(preview.html()).not.toContain('<input');
    expect(preview.html()).not.toContain('onclick');
    expect(preview.html()).not.toContain('style=');
  });

  it('resolves relative attachment images with snapshotId and imageToken, maps legacy S3 images, and blocks unsafe src', () => {
    const uuid = '11111111-2222-3333-4444-555555555555';
    const wrapper = mount(TextDocumentHistoryPanel, {
      props: {
        open: true,
        loading: false,
        items: [{ id: 'snap-uuid-1', revision: 4, createdAt: '2026-12-30T00:00:00Z' }],
        selected: {
          id: 'snap-uuid-1',
          revision: 4,
          html: [
            '<img src="attachments/фото.jpg" alt="Relative">',
            `<img src="/api/canvas/files/images/${uuid}.png" alt="Legacy">`,
            '<img src="https://cdn.example/pic.png" alt="External">',
            '<img src="../secret.png" alt="Traversal">',
            '<img src="attachments/xss.svg" alt="Svg">',
          ].join(''),
        },
        canEdit: false,
        restoring: false,
        labels,
        documentId: 'doc-42',
        imageToken: 'tok-hist',
      },
      global: {
        stubs: {
          Teleport: true,
          UiCard: { template: '<div><slot /></div>' },
        },
      },
    });

    const imgs = wrapper.findAll('.text-doc-history-preview img');
    expect(imgs).toHaveLength(5);
    expect(imgs[0]!.attributes('src')).toBe(
      'http://localhost:3001/api/text-documents/doc-42/attachment?path=attachments%2F%D1%84%D0%BE%D1%82%D0%BE.jpg&t=tok-hist&snapshotId=snap-uuid-1',
    );
    expect(imgs[0]!.attributes('referrerpolicy')).toBeUndefined();
    expect(imgs[1]!.attributes('src')).toBe(
      `http://localhost:3001/api/text-documents/doc-42/images/${uuid}.png?t=tok-hist`,
    );
    expect(imgs[2]!.attributes('src')).toBe('https://cdn.example/pic.png');
    expect(imgs[2]!.attributes('referrerpolicy')).toBe('no-referrer');
    expect(imgs[3]!.attributes('src')).toBeUndefined();
    expect(imgs[4]!.attributes('src')).toBeUndefined();
  });
});
