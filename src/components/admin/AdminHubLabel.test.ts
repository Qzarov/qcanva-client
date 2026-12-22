// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAnalyticsPanel from './AdminAnalyticsPanel.vue';
import { resetBytesQuotaFeature } from '../../storage-control/useBytesQuotaFeature';
import { useI18n } from '../../composables/useI18n';

const mocks = vi.hoisted(() => ({ analytics: vi.fn(), getStorageMap: vi.fn() }));
vi.mock('../../api/plans', async (orig) => ({ ...(await orig<typeof import('../../api/plans')>()), plansApi: { analytics: mocks.analytics } }));
vi.mock('../../api/drive', async (orig) => ({ ...(await orig<typeof import('../../api/drive')>()), driveApi: { getStorageMap: mocks.getStorageMap } }));

const report = {
  days: 30,
  users: { total: 1, active7: 1, active30: 1, signups: [] },
  plans: [],
  revenue: { monthlyCents: 0, series: [] },
  usage: { storageBytes: 1024, resources: 1, topByStorage: [], topByResources: [], atLimit: [], atLimitCount: 0 },
  content: { series: [] },
};

async function mountPanel() {
  const w = mount(AdminAnalyticsPanel, { global: { stubs: { AdminBarChart: true } } });
  await flushPromises();
  return w;
}

describe('admin panels name Q Hub only with features.bytesQuota', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBytesQuotaFeature();
    useI18n().setLocale('ru');
    mocks.analytics.mockResolvedValue(report);
  });

  it('feature_on_says_na_q_hub', async () => {
    mocks.getStorageMap.mockResolvedValue({ features: { bytesQuota: true } });
    expect((await mountPanel()).text()).toContain('Место на Q Hub');
  });

  it('feature_off_keeps_the_old_label', async () => {
    mocks.getStorageMap.mockResolvedValue({});
    const w = await mountPanel();
    expect(w.text()).not.toContain('Q Hub');
    expect(w.text()).toContain('Место');
  });
});
