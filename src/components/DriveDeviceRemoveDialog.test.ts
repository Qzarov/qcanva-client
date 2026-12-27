// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ revokeDevice: vi.fn(), getLogoutImpact: vi.fn() }));
vi.mock('../api/drive', async (orig) => ({ ...(await orig<typeof import('../api/drive')>()), driveApi: h }));

import { ApiError } from '../api/client';
import { useI18n } from '../composables/useI18n';
import DriveDeviceRemoveDialog from './DriveDeviceRemoveDialog.vue';

const empty = { files: 0, bytes: 0, sample: [] };
const risk = {
  nodeId: 'dev', belowRequired: empty, truncated: false,
  toZero: { files: 1, bytes: 10, sample: [{ fileId: 'i', name: 'a.jpg', path: '/a.jpg', copiesAfter: 0, required: 2 }] },
};
const UiModalStub = { template: '<div data-modal><slot /></div>' };
async function open() {
  const w = mount(DriveDeviceRemoveDialog, {
    props: { device: { id: 'dev', name: 'Phone' } as any, onlyHere: null, online: false },
    attachTo: document.body,
    global: { stubs: { UiModal: UiModalStub } },
  });
  await flushPromises();
  return w;
}

describe('removing a device: files at risk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    document.body.innerHTML = '';
    h.revokeDevice.mockResolvedValue({ revoked: true });
    h.getLogoutImpact.mockResolvedValue(risk);
  });

  it('lists the files and words it for a removed device; «Отмена» is focused', async () => {
    const w = await open();
    expect(h.getLogoutImpact).toHaveBeenCalledWith('dev');
    expect(w.findAll('[data-impact-file]')).toHaveLength(1);
    expect(w.get('[data-logout-impact]').text()).toContain('Если удалить это устройство');
    expect(document.activeElement).toBe(w.get('[data-remove-cancel]').element);
    expect(w.get('[data-remove-confirm]').text()).toBe('Всё равно удалить');
    await w.get('[data-remove-cancel]').trigger('click');
    expect(h.revokeDevice).not.toHaveBeenCalled();
  });

  it('removes exactly once', async () => {
    const w = await open();
    const el = w.get('[data-remove-confirm]').element as HTMLButtonElement;
    el.click();
    el.click();
    await flushPromises();
    el.click();
    expect(h.revokeDevice).toHaveBeenCalledTimes(1);
  });

  it('a hub without the check: the dialog is as before', async () => {
    h.getLogoutImpact.mockRejectedValue(new ApiError(404, 'x'));
    const w = await open();
    expect(w.find('[data-logout-impact]').exists()).toBe(false);
    expect(w.get('[data-remove-confirm]').text()).toBe('Удалить');
    expect(w.get('[data-remove-confirm]').attributes('disabled')).toBeUndefined();
  });

  it('a failed check is said plainly and removing stays possible as «всё равно»', async () => {
    h.getLogoutImpact.mockRejectedValue(new ApiError(503, 'x'));
    const w = await open();
    // This dialog's only-here warning has no «not checked» state: the sentence stays complete.
    expect(w.get('[data-impact-unknown] [role="alert"]').text()).toBe(useI18n().t('qcLogoutLosesUnknown'));
    expect(w.get('[data-impact-recheck]').attributes('aria-describedby')).toBeUndefined();
    expect(w.get('[data-remove-confirm]').text()).toBe('Всё равно удалить');
    expect(document.activeElement).toBe(w.get('[data-remove-cancel]').element);
    h.getLogoutImpact.mockResolvedValue({ ...risk, toZero: empty });
    await w.get('[data-impact-recheck]').trigger('click');
    await flushPromises();
    expect(w.find('[data-impact-unknown]').exists()).toBe(false);
    expect(w.get('[data-remove-confirm]').text()).toBe('Удалить');
    await w.get('[data-remove-confirm]').trigger('click');
    expect(h.revokeDevice).toHaveBeenCalledTimes(1);
  });
});
