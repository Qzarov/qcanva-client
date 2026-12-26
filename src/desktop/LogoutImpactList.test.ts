// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../composables/useI18n';
import type { DriveLogoutImpact } from '../api/drive';
import LogoutImpactList from './LogoutImpactList.vue';

const s = (n: number, name = `f${n}.jpg`) => ({ fileId: `id${n}`, name, path: `/Фото/${name}`, copiesAfter: 1, required: 2 });
const empty = { files: 0, bytes: 0, sample: [] };
const impact = (p: Partial<DriveLogoutImpact>): DriveLogoutImpact => ({ nodeId: 'n1', belowRequired: empty, toZero: empty, truncated: false, ...p });

describe('LogoutImpactList', () => {
  beforeEach(() => { useI18n().setLocale('ru'); });

  it('lists the names, the total size and no codes', () => {
    const w = mount(LogoutImpactList, { props: { impact: impact({ toZero: { files: 3, bytes: 3 * 1024 * 1024, sample: [s(1), s(2), s(3)] } }) } });
    expect(w.findAll('[data-impact-file]').map((e) => e.find('[data-impact-name]').text())).toEqual(['f1.jpg', 'f2.jpg', 'f3.jpg']);
    expect(w.get('[data-impact-group="zero"]').text()).toContain('3 МБ'.replace('МБ', 'MB'));
    expect(w.find('[data-impact-group="below"]').exists()).toBe(false);
    expect(w.find('[data-impact-more]').exists()).toBe(false);
    expect(w.text()).not.toMatch(/toZero|belowRequired|copiesAfter|id1/);
  });

  it('a truncated answer says how many more there are', () => {
    const w = mount(LogoutImpactList, { props: { impact: impact({ truncated: true, toZero: { files: 60, bytes: 10, sample: [s(1), s(2)] } }) } });
    expect(w.get('[data-impact-more]').text()).toBe('и ещё 58');
  });

  it('shows per-file sizes when the hub sends sizeBytes, and keeps the group total', () => {
    const w = mount(LogoutImpactList, { props: { impact: impact({ toZero: { files: 2, bytes: 3072, sample: [{ ...s(1), sizeBytes: 1024 }, { ...s(2), sizeBytes: 2048 }] } }) } });
    expect(w.findAll('[data-impact-size]').map((e) => e.text())).toEqual(['1 KB', '2 KB']);
    expect(w.get('[data-impact-group="zero"] h3').text()).toContain('3 KB');
  });

  it('without sizeBytes only the group total is shown', () => {
    const w = mount(LogoutImpactList, { props: { impact: impact({ toZero: { files: 1, bytes: 3072, sample: [s(1)] } }) } });
    expect(w.find('[data-impact-size]').exists()).toBe(false);
    expect(w.get('[data-impact-group="zero"] h3').text()).toContain('3 KB');
  });

  it('below the required count shows how many copies stay', () => {
    const w = mount(LogoutImpactList, { props: { impact: impact({ belowRequired: { files: 1, bytes: 1024, sample: [s(1)] } }) } });
    expect(w.get('[data-impact-group="below"] [data-impact-file]').text()).toContain('копий: 1 из 2');
  });

  it('marks the files that are already in the trash', () => {
    const w = mount(LogoutImpactList, { props: { impact: impact({ toZero: { files: 2, bytes: 10, sample: [{ ...s(1), trashed: true }, { ...s(2), trashed: false }] } }) } });
    const items = w.findAll('[data-impact-file]');
    expect(items[0]!.get('[data-impact-trashed]').text()).toBe('в корзине');
    expect(items[1]!.find('[data-impact-trashed]').exists()).toBe(false);
    useI18n().setLocale('en');
    const en = mount(LogoutImpactList, { props: { impact: impact({ toZero: { files: 1, bytes: 10, sample: [{ ...s(1), trashed: true }] } }) } });
    expect(en.get('[data-impact-trashed]').text()).toBe('in trash');
  });

  it('has qcLogoutLoses texts in ru and en', () => {
    const { t, setLocale } = useI18n();
    for (const key of ['qcLogoutLoses', 'qcLogoutLosesZero', 'qcLogoutLosesBelow', 'qcLogoutLosesMore', 'qcLogoutLosesCopies', 'qcLogoutLosesAnyway'] as const) {
      setLocale('ru');
      const ru = t(key);
      setLocale('en');
      const en = t(key);
      expect(ru).not.toBe(key);
      expect(en).not.toBe(key);
      expect(ru).not.toBe(en);
    }
  });
});
