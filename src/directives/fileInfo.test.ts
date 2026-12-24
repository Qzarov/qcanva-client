// @vitest-environment jsdom

import fs from 'node:fs';
import path from 'node:path';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import { FILE_INFO_DELAY_MS, FILE_INFO_GRACE_MS, hideFileInfo, vFileInfo } from './fileInfo';
import { fileInfo } from '../dashboard/file-info';
import { useI18n } from '../composables/useI18n';
import DashboardFolderFiles from '../components/dashboard/DashboardFolderFiles.vue';
import DashboardYandexDisk from '../components/dashboard/DashboardYandexDisk.vue';
import DashboardSpace from '../components/dashboard/DashboardSpace.vue';
import DashboardResourceCard from '../components/dashboard/DashboardResourceCard.vue';
import { driveApi } from '../api/drive';
import { yandexDisk } from '../api/yandexDisk';
import { spacesApi } from '../api/spaces';
import { resetYandexDiskStatus, useYandexDisk } from '../composables/useYandexDisk';

vi.mock('../api/drive', async () => {
  const actual = await vi.importActual<typeof import('../api/drive')>('../api/drive');
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFolderItems: vi.fn(),
      getThumbLinks: vi.fn().mockResolvedValue({ links: {} }),
    },
    downloadDriveFile: vi.fn(),
  };
});

vi.mock('../api/yandexDisk', async () => {
  const actual = await vi.importActual<typeof import('../api/yandexDisk')>('../api/yandexDisk');
  return {
    ...actual,
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({
        enabled: true,
        connected: true,
        reconnectRequired: false,
        login: 'vlad',
        displayName: 'Vlad',
        email: null,
        avatarUrl: null,
      }),
      list: vi.fn(),
    },
  };
});

vi.mock('../api/spaces', () => ({
  spacesApi: {
    get: vi.fn(),
    feed: vi.fn(),
    feedTypes: vi.fn().mockResolvedValue({ types: [] }),
    yandexDownload: vi.fn(),
  },
}));

vi.mock('../composables/useSpaces', () => ({
  useSpaces: () => ({
    spaces: { value: [] },
    loaded: { value: true },
    load: vi.fn().mockResolvedValue([]),
  }),
}));

enableAutoUnmount(afterEach);

function dispatchPointer(el: Element, type: string, pointerType = 'mouse') {
  const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
  const ev = new EventCtor(type, { bubbles: false, cancelable: true });
  Object.defineProperty(ev, 'pointerType', { value: pointerType, configurable: true });
  el.dispatchEvent(ev);
}

describe('v-file-info hover metadata card (#21)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    hideFileInfo();
    document.body.innerHTML = '';
    useI18n().setLocale('ru');
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
  });

  afterEach(() => {
    hideFileInfo();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('shows Size, Type, and Modified after hover delay on DashboardFolderFiles and hides on leave, dragstart, contextmenu, scroll, and Escape', async () => {
    vi.mocked(driveApi.getFolderItems).mockImplementation(async (_folderId, params) => {
      if (params?.slice === 'files') {
        return {
          items: [
            {
              kind: 'photo',
              id: 'f-barovia',
              name: 'map_of_Barovia.png',
              mime: 'image/png',
              sizeBytes: Math.round(2.4 * 1024 * 1024),
              sortDate: '2026-12-06T10:27:00Z',
              updatedAt: '2026-12-06T10:27:00Z',
              ownerId: 'u-1',
              folderId: 'folder-1',
            },
          ],
          nextCursor: null,
        };
      }
      return { items: [], nextCursor: null };
    });

    const wrapper = mount(DashboardFolderFiles, {
      attachTo: document.body,
      props: { folderId: 'folder-1', selectable: true },
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();

    const card = wrapper.get('[data-folder-file="f-barovia"]').element;

    // Hover starts delay — NOT visible immediately (prevents sweep flicker)
    dispatchPointer(card, 'pointerenter', 'mouse');
    expect(document.body.querySelector('[data-file-info].visible')).toBeNull();

    // After FILE_INFO_DELAY_MS (~260ms) it appears with RU labels & metadata
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    const panel = document.body.querySelector<HTMLElement>('[data-file-info]');
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('visible')).toBe(true);
    expect(panel!.textContent).toContain('map_of_Barovia.png');
    expect(panel!.textContent).toContain('Размер');
    expect(panel!.textContent).toContain('2,4 МБ');
    expect(panel!.textContent).toContain('Тип');
    expect(panel!.textContent).toContain('PNG · image/png');
    expect(panel!.textContent).toContain('Изменён');

    // Leaving gives time to reach the card; over it the card stays and a click copies a value
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    card.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
    vi.advanceTimersByTime(FILE_INFO_GRACE_MS - 20);
    dispatchPointer(panel!, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_GRACE_MS * 3);
    expect(panel!.classList.contains('visible')).toBe(true);
    panel!.querySelector<HTMLElement>('dd')!.click();
    expect(writeText).toHaveBeenCalledWith(panel!.querySelector('dd')!.textContent);
    Reflect.deleteProperty(navigator, 'clipboard');
    dispatchPointer(panel!, 'pointerleave', 'mouse');
    expect(panel!.classList.contains('visible')).toBe(false);

    // Without reaching the card it hides after the grace time
    dispatchPointer(card, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    card.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
    vi.advanceTimersByTime(FILE_INFO_GRACE_MS + 10);
    expect(panel!.classList.contains('visible')).toBe(false);

    // Re-show and verify dragstart hides immediately
    dispatchPointer(card, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    expect(panel!.classList.contains('visible')).toBe(true);
    card.dispatchEvent(new Event('dragstart'));
    expect(panel!.classList.contains('visible')).toBe(false);

    // Re-show and verify contextmenu hides immediately
    dispatchPointer(card, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    expect(panel!.classList.contains('visible')).toBe(true);
    card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(panel!.classList.contains('visible')).toBe(false);

    // Re-show and verify scroll & Escape hide immediately
    dispatchPointer(card, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    expect(panel!.classList.contains('visible')).toBe(true);
    window.dispatchEvent(new Event('scroll'));
    expect(panel!.classList.contains('visible')).toBe(false);

    dispatchPointer(card, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    expect(panel!.classList.contains('visible')).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(panel!.classList.contains('visible')).toBe(false);
  });

  it('localizes labels to EN (Size, Type, Modified), suppresses on touch/coarse devices, and clamps within viewport', async () => {
    useI18n().setLocale('en');
    const { t, locale } = useI18n();

    const Host = defineComponent({
      directives: { fileInfo: vFileInfo },
      setup() {
        return {
          info: fileInfo(
            {
              name: 'map_of_Barovia.png',
              size: Math.round(2.4 * 1024 * 1024),
              mime: 'image/png',
              modified: '2026-12-06T18:27:00Z',
            },
            t,
            locale.value,
          ),
        };
      },
      template: '<article data-tile v-file-info="info">Tile</article>',
    });

    const wrapper = mount(Host, { attachTo: document.body });
    const tile = wrapper.get('[data-tile]').element as HTMLElement;
    vi.spyOn(tile, 'getBoundingClientRect').mockReturnValue({
      top: 720,
      bottom: 760,
      left: 980,
      right: 1120,
      width: 140,
      height: 40,
      x: 980,
      y: 720,
      toJSON: () => ({}),
    } as DOMRect);

    // Touch pointer never opens tooltip
    dispatchPointer(tile, 'pointerenter', 'touch');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 50);
    expect(document.body.querySelector('[data-file-info].visible')).toBeNull();

    // Mouse hover opens EN tooltip flipped above near bottom viewport edge and clamped horizontally
    dispatchPointer(tile, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    const panel = document.body.querySelector<HTMLElement>('[data-file-info]')!;
    expect(panel.classList.contains('visible')).toBe(true);
    expect(panel.textContent).toContain('Size');
    expect(panel.textContent).toContain('Type');
    expect(panel.textContent).toContain('PNG · image/png');
    expect(panel.textContent).toContain('Modified');
    expect(panel.dataset.side).toBe('top');
    expect(parseInt(panel.style.left, 10)).toBeGreaterThanOrEqual(8);

    // Coarse-only device suppresses hover even on mouseenter
    hideFileInfo();
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    tile.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 50);
    expect(panel.classList.contains('visible')).toBe(false);
  });

  it('works across DashboardYandexDisk, DashboardSpace (files & resources), and DashboardResourceCard, with matte CSS contract', async () => {
    // 1. DashboardYandexDisk file tile
    localStorage.setItem('token', 'test-token');
    resetYandexDiskStatus();
    vi.mocked(yandexDisk.list).mockResolvedValue({
      item: { path: '/', name: 'Disk', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
      items: [
        { path: '/castle.png', name: 'castle.png', type: 'file', size: 1024 * 512, mime: 'image/png', mediaType: 'image', md5: null, createdAt: null, modifiedAt: '2026-12-06T12:00:00Z', publicUrl: null, previewUrl: null },
      ],
      total: 1,
      offset: 0,
      limit: 200,
    });
    await useYandexDisk().load(true);

    const yd = mount(DashboardYandexDisk, {
      attachTo: document.body,
      props: { path: '/', viewMode: 'grid' },
    });
    await flushPromises();

    dispatchPointer(yd.get('[data-yandex-file="/castle.png"]').element, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    let panel = document.body.querySelector<HTMLElement>('[data-file-info]')!;
    expect(panel.classList.contains('visible')).toBe(true);
    expect(panel.textContent).toContain('castle.png');
    expect(panel.textContent).toContain('512 КБ');
    expect(panel.textContent).toContain('PNG · image/png');
    yd.unmount();
    localStorage.removeItem('token');
    resetYandexDiskStatus();

    // 2. DashboardSpace file tile & resource tile
    vi.mocked(spacesApi.get).mockResolvedValue({
      id: 'space-1',
      name: 'Campaign',
      role: 'owner',
      owner: { id: 'u-1', name: 'Vlad', email: 'v@example.com' },
      members: [],
      sources: [],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-06T00:00:00Z',
    });
    vi.mocked(spacesApi.feed).mockResolvedValue({
      items: [
        {
          key: 'q:file:f-1',
          sourceId: 's-1',
          origin: 'qspace',
          kind: 'file',
          id: 'f-1',
          path: null,
          name: 'tokens.png',
          mime: 'image/png',
          mediaType: 'image',
          size: 204800,
          updatedAt: '2026-12-06T11:00:00Z',
          addedBy: { id: 'u-1', name: 'Vlad' },
          previewUrl: null,
        },
        {
          key: 'q:canvas:c-1',
          sourceId: 's-1',
          origin: 'qspace',
          kind: 'canvas',
          id: 'c-1',
          path: null,
          name: 'Ravenloft Map',
          mime: null,
          mediaType: null,
          size: null,
          updatedAt: '2026-12-06T11:30:00Z',
          addedBy: { id: 'u-1', name: 'Vlad' },
          previewUrl: null,
        },
      ],
      offset: 0,
      limit: 60,
      nextOffset: null,
    });
    const sp = mount(DashboardSpace, {
      attachTo: document.body,
      props: { spaceId: 'space-1', viewMode: 'grid', meId: 'u-1', folderOptions: [] },
    });
    await flushPromises();

    dispatchPointer(sp.get('[data-space-item="q:file:f-1"]').element, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    panel = document.body.querySelector<HTMLElement>('[data-file-info]')!;
    expect(panel.classList.contains('visible')).toBe(true);
    expect(panel.textContent).toContain('tokens.png');
    expect(panel.textContent).toContain('200 КБ');

    dispatchPointer(sp.get('[data-space-item="q:canvas:c-1"]').element, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    expect(panel.classList.contains('visible')).toBe(true);
    expect(panel.textContent).toContain('Ravenloft Map');
    sp.unmount();

    // 3. DashboardResourceCard
    const rc = mount(DashboardResourceCard, {
      attachTo: document.body,
      props: {
        resource: { id: 'doc-1', title: 'Session Notes', updatedAt: '2026-12-06T12:00:00Z' },
        kind: 'text-document',
        titleFallback: 'Untitled',
        iconLabel: 'Документ',
        selectLabel: 'Выбрать',
        dateLabel: '6 дек.',
        mobileDateLabel: '6 дек.',
        menuId: 'text-document:doc-1',
      },
      global: { stubs: { ResourceThumb: true } },
    });
    await nextTick();
    dispatchPointer(rc.element, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS + 10);
    panel = document.body.querySelector<HTMLElement>('[data-file-info]')!;
    expect(panel.classList.contains('visible')).toBe(true);
    expect(panel.textContent).toContain('Session Notes');
    expect(panel.textContent).toContain('Документ');
    rc.unmount();

    // 4. Unified matte CSS contract
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/14-dashboard-dialogs.css'), 'utf8');
    const rule = css.match(/\.ui-file-info\s*\{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('position: fixed;');
    expect(rule).not.toContain('pointer-events: none;');
    expect(rule).toContain('var(--ui-modal-surface');
    expect(rule).toContain('var(--ui-modal-border');
  });
});

describe('the card waits for the pointer to rest', () => {
  const Tiles = defineComponent({
    directives: { fileInfo: vFileInfo },
    template: `<div><article data-a v-file-info="{ title: 'A', rows: [] }">A</article><article data-b v-file-info="{ title: 'B', rows: [] }">B</article></div>`,
  });
  const move = (el: Element, x: number) => el.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: x, clientY: 0, pointerType: 'mouse' }));
  const enter = (el: Element) => el.dispatchEvent(new MouseEvent('mouseenter', { clientX: 0, clientY: 0 }));
  const shown = () => document.body.querySelector('[data-file-info].visible')?.textContent ?? '';

  beforeEach(() => {
    vi.useFakeTimers();
    hideFileInfo();
    document.body.innerHTML = '';
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
  });
  afterEach(() => {
    hideFileInfo();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('never shows under a slowly moving mouse, shows after a second of rest, and makes the next tile wait too', () => {
    const wrapper = mount(Tiles, { attachTo: document.body });
    const [a, b] = [wrapper.get('[data-a]').element, wrapper.get('[data-b]').element];

    enter(a);
    for (let x = 3; x <= 60; x += 3) {
      vi.advanceTimersByTime(300);
      move(a, x);
    }
    expect(shown()).toBe('');

    // A tremor of two pixels is rest.
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS / 2);
    move(a, 61);
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS / 2 + 10);
    expect(shown()).toContain('A');

    a.dispatchEvent(new MouseEvent('mouseleave'));
    enter(b);
    vi.advanceTimersByTime(FILE_INFO_DELAY_MS - 20);
    expect(shown()).toBe('');
    vi.advanceTimersByTime(30);
    expect(shown()).toContain('B');
  });
});
