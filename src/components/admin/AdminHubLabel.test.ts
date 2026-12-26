// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAnalyticsPanel from './AdminAnalyticsPanel.vue';
import AdminUserPlanDialog from './AdminUserPlanDialog.vue';
import { useI18n } from '../../composables/useI18n';

const mocks = vi.hoisted(() => ({ analytics: vi.fn(), ofUser: vi.fn(), list: vi.fn() }));
vi.mock('../../api/plans', async (orig) => ({ ...(await orig<typeof import('../../api/plans')>()), plansApi: { analytics: mocks.analytics, ofUser: mocks.ofUser, list: mocks.list } }));

const GB = 1024 ** 3;
const person = { userId: 'u1', email: 'a@b.c', name: 'Ann', planName: 'Pro', maxResources: 10, maxStorageBytes: 5 * GB, resources: 1, storageBytes: GB };
const report = (basis?: 'hub' | 'legacy') => ({
  days: 30,
  users: { total: 1, active7: 1, active30: 1, signups: [] },
  plans: [],
  revenue: { monthlyCents: 0, series: [] },
  usage: { storageBytes: 1024, ...(basis ? { storageBasis: basis } : {}), resources: 1, topByStorage: [person], topByResources: [], atLimit: [], atLimitCount: 0 },
  content: { series: [] },
});

async function mountPanel() {
  const w = mount(AdminAnalyticsPanel, { global: { stubs: { AdminBarChart: true } } });
  await flushPromises();
  return w;
}
const headers = (w: ReturnType<typeof mount>) => w.findAll('[data-analytics-people] thead th').map((th) => th.text());

describe('admin analytics header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
  });

  it('basis_hub_labels_only_the_storage_header', async () => {
    mocks.analytics.mockResolvedValue(report('hub'));
    const w = await mountPanel();
    expect(headers(w)).toEqual(['Имя', 'Тариф', 'Объекты', 'Место на Q Hub']);
    expect(w.text()).toContain('Место на Q Hub');
  });

  for (const basis of [undefined, 'legacy'] as const) {
    it(`basis_${basis ?? 'absent'}_keeps_the_old_headers`, async () => {
      mocks.analytics.mockResolvedValue(report(basis));
      const w = await mountPanel();
      expect(headers(w)).toEqual(['Имя', 'Тариф', 'Объекты', 'Место']);
      expect(w.text()).not.toContain('Q Hub');
    });
  }
});

describe('admin user plan dialog suffix', () => {
  const plan = { id: 'p', name: 'Pro', maxResources: 10, maxStorageBytes: 5 * GB, canCreateSpaces: true };
  const open = async (usage: Record<string, unknown>) => {
    mocks.ofUser.mockResolvedValue({ plan, usage: { resources: 1, storageBytes: GB, ...usage }, history: [] });
    mocks.list.mockResolvedValue([]);
    const w = mount(AdminUserPlanDialog, { props: { user: { id: 'u1', name: 'Ann', email: 'a@b.c' } }, global: { stubs: { UiModal: { template: '<div><slot /></div>' }, Transition: false } } });
    await flushPromises();
    return w;
  };

  beforeEach(() => { vi.clearAllMocks(); useI18n().setLocale('ru'); });

  it('suffix_only_with_basis_hub', async () => {
    expect((await open({ storageBasis: 'hub' })).get('[data-user-plan-usage]').text()).toMatch(/1 ГБ \/ 5 ГБ на Q Hub$/);
    expect((await open({})).get('[data-user-plan-usage]').text()).not.toContain('Q Hub');
  });
});
