// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem, PersonSummary, PhotoDetails, PhotoFaceDto } from '../../api/photos';
import type { SpaceSummary } from '../../api/spaces';

const detailsMock = vi.fn<(id: string) => Promise<PhotoDetails>>();
const listPeopleMock = vi.fn();
const updateFaceMock = vi.fn();
const spacesListMock = vi.fn<() => Promise<{ spaces: SpaceSummary[] }>>();
const renditionMock = vi.fn<(hash: string, size: string) => Promise<string>>();

vi.mock('../../api/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/photos')>();
  return {
    ...actual,
    photosApi: {
      ...actual.photosApi,
      details: (id: string) => detailsMock(id),
      listPeople: (opts?: unknown) => listPeopleMock(opts),
      updateFace: (faceId: string, patch: unknown) => updateFaceMock(faceId, patch),
    },
    renditionUrl: (hash: string, size: string) => renditionMock(hash, size),
  };
});

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    list: () => spacesListMock(),
    addItems: vi.fn().mockResolvedValue({ added: 1 }),
    removeItems: vi.fn().mockResolvedValue({ removed: 1 }),
    create: vi.fn().mockResolvedValue({ id: 'sp-new' }),
  },
}));

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: vi.fn().mockResolvedValue('ok'),
    resolveDownloadUrl: (u: string) => u,
  };
});

function mkItem(over: Partial<FeedItem> = {}): FeedItem {
  return {
    fileId: 'ph-1',
    hash: 'h-ph-1',
    name: 'IMG_6250.jpg',
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: '2026-12-20T10:45:00.000Z',
    localTakenAt: '2026-12-20T10:45:00',
    width: 800,
    height: 600,
    durationSec: null,
    bytes: 4_200_000,
    folderId: 'folder-1',
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

const sampleFaces: PhotoFaceDto[] = [
  {
    faceId: 'f-mama',
    personId: 'p-mama',
    personName: 'Мама',
    personHidden: false,
    personPhotoCount: 2,
    box: { x1: 120, y1: 110, x2: 260, y2: 260 },
    imageWidth: 800,
    imageHeight: 600,
    score: 0.97,
    cropUrl: '/api/photos/faces/f-mama/crop',
    source: 'ml',
  },
  {
    faceId: 'f-anya',
    personId: 'p-anya',
    personName: 'Аня',
    personHidden: false,
    personPhotoCount: 6,
    box: { x1: 420, y1: 120, x2: 560, y2: 270 },
    imageWidth: 800,
    imageHeight: 600,
    score: 0.95,
    cropUrl: '/api/photos/faces/f-anya/crop',
    source: 'ml',
  },
];

const candidatePeople: PersonSummary[] = [
  {
    id: 'p-anya',
    name: 'Аня',
    count: 6,
    ownCount: 6,
    sharedCount: 0,
    pinned: true,
    hidden: false,
    birthDate: null,
    coverFaceId: 'f-anya',
    thumbUrl: '/api/photos/faces/f-anya/crop',
  },
  {
    id: 'p-vanya',
    name: 'Ваня',
    count: 3,
    ownCount: 3,
    sharedCount: 0,
    pinned: false,
    hidden: false,
    birthDate: null,
    coverFaceId: 'f-vanya',
    thumbUrl: '/api/photos/faces/f-vanya/crop',
  },
];

function mkDetails(faces: PhotoFaceDto[] = sampleFaces): PhotoDetails {
  return {
    item: mkItem(),
    meta: {
      cameraMake: 'Apple',
      cameraModel: 'iPhone 15 Pro',
      lens: null,
      gpsLat: null,
      gpsLon: null,
      timeZone: null,
      orientation: 1,
      livePhotoCid: null,
      motionPhoto: false,
    },
    folderPath: [{ id: 'folder-1', name: 'Семья' }],
    albums: [],
    edit: { description: '', rating: null, favorite: false },
    storage: { hubCopy: 'present', replicas: [] },
    ai: null,
    faces,
  };
}

describe('PhotoPanel faces (T-039 3A)', () => {
  let wrapper: VueWrapper | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    detailsMock.mockResolvedValue(mkDetails());
    listPeopleMock.mockResolvedValue({ people: candidatePeople });
    spacesListMock.mockResolvedValue({ spaces: [] });
    renditionMock.mockResolvedValue('/api/media/h-ph-1/rendition?size=preview');
    updateFaceMock.mockImplementation(async (faceId: string, patch: { personId?: string | null; dismissed?: boolean }) => ({
      ...sampleFaces.find((f) => f.faceId === faceId)!,
      personId: patch.personId ?? null,
      personName: patch.personId === 'p-vanya' ? 'Ваня' : null,
    }));
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    vi.unstubAllEnvs();
    document.body.innerHTML = '';
  });

  it('renders faces section, activates bbox on click, and handles reassign / not-person / dismiss / open-person', async () => {
    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '1');
    const { default: PhotoPanel } = await import('./PhotoPanel.vue');

    wrapper = mount(PhotoPanel, {
      props: { fileId: 'ph-1', item: mkItem() },
      attachTo: document.body,
    });
    await flushPromises();

    const facesSec = wrapper.get('[data-testid="photo-panel-faces"]');
    expect(facesSec.findAll('.pp-face-chip')).toHaveLength(2);
    expect(wrapper.findAll('.pp-bbox-box')).toHaveLength(2);

    // Click Мама face chip -> bbox highlights & popover opens
    await facesSec.findAll('.pp-face-chip')[0]!.trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-bbox-face="f-mama"]').classes()).toContain('is-active');
    expect(document.body.querySelector('[data-testid="photo-face-popover"]')).toBeTruthy();

    // Open all photos for Мама -> emits open-person
    (document.body.querySelector('[data-testid="face-pop-goto"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(wrapper.emitted('open-person')).toEqual([['p-mama']]);

    // Re-open popover and click "Это не Мама" -> unassigns personId: null
    await facesSec.findAll('.pp-face-chip')[0]!.trigger('click');
    await flushPromises();
    (document.body.querySelector('[data-testid="face-pop-not-person"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(updateFaceMock).toHaveBeenCalledWith('f-mama', { personId: null });
    expect(wrapper.emitted('faces-changed')).toHaveLength(1);

    // Re-open popover and dismiss face (false positive) -> removes face from DOM
    await facesSec.findAll('.pp-face-chip')[0]!.trigger('click');
    await flushPromises();
    (document.body.querySelector('[data-testid="face-pop-dismiss"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(updateFaceMock).toHaveBeenCalledWith('f-mama', { dismissed: true });
    expect(wrapper.findAll('.pp-face-chip')).toHaveLength(1);
  });

  it('hides faces section and bbox layer completely when VITE_QSPACE_FACES_ENABLED=0', async () => {
    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '0');
    const { default: PhotoPanel } = await import('./PhotoPanel.vue');

    wrapper = mount(PhotoPanel, {
      props: { fileId: 'ph-1', item: mkItem() },
      attachTo: document.body,
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="photo-panel-faces"]').exists()).toBe(false);
    expect(wrapper.find('.pp-bbox-layer').exists()).toBe(false);
  });

  it('computes contained bbox coordinates for portrait photos inside 4:3 preview and closes desktop popover on Escape', async () => {
    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '1');
    const portraitFace: PhotoFaceDto = {
      faceId: 'f-portrait',
      personId: 'p-anya',
      personName: 'Аня',
      personHidden: false,
      personPhotoCount: 6,
      // Centered half-width box on a 600x1200 (1:2) portrait photo
      box: { x1: 150, y1: 300, x2: 450, y2: 600 },
      imageWidth: 600,
      imageHeight: 1200,
      score: 0.96,
      cropUrl: '/api/photos/faces/f-portrait/crop',
      source: 'ml',
    };
    detailsMock.mockResolvedValueOnce(mkDetails([portraitFace]));
    const { default: PhotoPanel } = await import('./PhotoPanel.vue');

    wrapper = mount(PhotoPanel, {
      props: { fileId: 'ph-portrait', item: mkItem({ fileId: 'ph-portrait', width: 600, height: 1200 }) },
      attachTo: document.body,
    });
    await flushPromises();

    // Inside a 4:3 box (ratio 1.3333), a 1:2 portrait (ratio 0.5) occupies drawW/boxW = 0.5 / (4/3) = 37.5%,
    // offsetX = (100% - 37.5%) / 2 = 31.25%.
    // Face x1=150/600=25%, width=300/600=50% -> left = 31.25 + 0.25*37.5 = 40.625%, width = 0.5*37.5 = 18.75%.
    const bboxEl = wrapper.get('[data-bbox-face="f-portrait"]').element as HTMLElement;
    expect(Number.parseFloat(bboxEl.style.left)).toBeCloseTo(40.625, 2);
    expect(Number.parseFloat(bboxEl.style.width)).toBeCloseTo(18.75, 2);
    expect(Number.parseFloat(bboxEl.style.top)).toBeCloseTo(25, 2);
    expect(Number.parseFloat(bboxEl.style.height)).toBeCloseTo(25, 2);

    // Desktop popover opens with data-floating-popup and closes on document Escape
    await wrapper.get('[data-panel-face="f-portrait"]').trigger('click');
    await flushPromises();
    const pop = document.body.querySelector('[data-testid="photo-face-popover"]');
    expect(pop).toBeTruthy();
    expect(pop?.hasAttribute('data-floating-popup')).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flushPromises();
    expect(document.body.querySelector('[data-testid="photo-face-popover"]')).toBeNull();
  });
});
