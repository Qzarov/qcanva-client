// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlanSettingsPanel from './PlanSettingsPanel.vue';
import { resetBytesQuotaFeature } from '../../storage-control/useBytesQuotaFeature';
import { useI18n } from '../../composables/useI18n';

const mocks = vi.hoisted(() => ({ mine: vi.fn(), getStorageMap: vi.fn() }));
vi.mock('../../api/plans', async (orig) => ({ ...(await orig<typeof import('../../api/plans')>()), plansApi: { mine: mocks.mine } }));
vi.mock('../../api/drive', async (orig) => ({ ...(await orig<typeof import('../../api/drive')>()), driveApi: { getStorageMap: mocks.getStorageMap } }));

const GB = 1024 ** 3;
const info = (usage: Record<string, number>) => ({
  plan: { id: 'p', name: 'Pro', description: '', maxResources: 10, maxStorageBytes: 50 * GB, canCreateSpaces: true, grantId: null, endsAt: null },
  usage: { resources: 1, ...usage },
  history: [],
});

async function mountPanel() {
  const w = mount(PlanSettingsPanel);
  await flushPromises();
  return w;
}

describe('PlanSettingsPanel hub bytes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBytesQuotaFeature();
  });

  for (const lang of ['ru', 'en'] as const) {
    it(`shows the total line when totalBytes is a number (${lang})`, async () => {
      useI18n().setLocale?.(lang);
      mocks.getStorageMap.mockResolvedValue({ features: { bytesQuota: true } });
      mocks.mine.mockResolvedValue(info({ storageBytes: 5 * GB, totalBytes: 12 * GB }));
      const w = await mountPanel();
      const line = w.find('[data-settings-plan-total]');
      expect(line.exists()).toBe(true);
      expect(line.text()).toContain('12');
      expect(w.text()).toContain(lang === 'ru' ? 'Место на Q Hub' : 'Storage on Q Hub');
    });
  }

  it('old hub: no second line and the old label', async () => {
    useI18n().setLocale?.('ru');
    mocks.getStorageMap.mockResolvedValue({});
    mocks.mine.mockResolvedValue(info({ storageBytes: 5 * GB }));
    const w = await mountPanel();
    expect(w.find('[data-settings-plan-total]').exists()).toBe(false);
    expect(w.text()).not.toContain('Q Hub');
    expect(w.find('[data-settings-plan-storage]').text()).toContain('5');
  });

  it('storage-map failure keeps the old label', async () => {
    mocks.getStorageMap.mockRejectedValue(new Error('x'));
    mocks.mine.mockResolvedValue(info({ storageBytes: 5 * GB }));
    const w = await mountPanel();
    expect(w.text()).not.toContain('Q Hub');
  });
});
