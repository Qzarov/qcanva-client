// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlanSettingsPanel from './PlanSettingsPanel.vue';
import { useI18n } from '../../composables/useI18n';

const mocks = vi.hoisted(() => ({ mine: vi.fn() }));
vi.mock('../../api/plans', async (orig) => ({ ...(await orig<typeof import('../../api/plans')>()), plansApi: { mine: mocks.mine } }));

const GB = 1024 ** 3;
const info = (usage: Record<string, unknown>) => ({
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
  });

  for (const lang of ['ru', 'en'] as const) {
    it(`shows the total line when totalBytes is a number (${lang})`, async () => {
      useI18n().setLocale(lang);
      mocks.mine.mockResolvedValue(info({ storageBytes: 5 * GB, totalBytes: 12 * GB, storageBasis: 'hub' }));
      const w = await mountPanel();
      const line = w.find('[data-settings-plan-total]');
      expect(line.exists()).toBe(true);
      expect(line.text()).toContain('12');
      expect(w.text()).toContain(lang === 'ru' ? 'Место на Q Hub' : 'Storage on Q Hub');
    });
  }

  it('old hub: no second line and the old label', async () => {
    useI18n().setLocale('ru');
    mocks.mine.mockResolvedValue(info({ storageBytes: 5 * GB }));
    const w = await mountPanel();
    expect(w.find('[data-settings-plan-total]').exists()).toBe(false);
    expect(w.text()).not.toContain('Q Hub');
    expect(w.find('[data-settings-plan-storage]').text()).toContain('5');
  });

  it('totalBytes alone does not rename the label: the basis decides', async () => {
    mocks.mine.mockResolvedValue(info({ storageBytes: 5 * GB, totalBytes: 12 * GB }));
    const w = await mountPanel();
    expect(w.text()).not.toContain('Q Hub');
  });
});
