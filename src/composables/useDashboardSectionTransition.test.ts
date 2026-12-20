// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import type { DashboardSection } from '../dashboard/navigation';
import { useDashboardSectionTransition } from './useDashboardSectionTransition';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setup(enabled = true, reduced = false) {
  vi.stubEnv('VITE_QSPACE_SECTION_MOTION_ENABLED', enabled ? '1' : '');
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  const activeSection = ref<DashboardSection>({ kind: 'recent' });
  const gallery = ref('library');
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  const shell = Object.assign(document.createElement('div'), { animate });
  const wrapper = mount({
    setup: () => useDashboardSectionTransition({
      activeSection,
      folders: ref([]),
      dashboardShell: ref(shell),
      galleryLocation: () => [gallery.value],
    }),
    render: () => null,
  });
  const move = async (section: DashboardSection) => {
    activeSection.value = section;
    await nextTick();
  };
  return { wrapper, animate, cancel, move, gallery };
}

it('animates only new destinations and cancels on navigation and unmount', async () => {
  const { wrapper, animate, cancel, move, gallery } = setup();
  expect(animate).not.toHaveBeenCalled();
  await move({ kind: 'shared' });
  await move({ kind: 'shared' });
  expect(animate).toHaveBeenCalledTimes(1);
  expect(cancel).not.toHaveBeenCalled();
  await move({ kind: 'folder', folderId: 'a' });
  await move({ kind: 'folder', folderId: 'b' });
  expect(wrapper.vm.navDirection).toBe('none');
  await move({ kind: 'yandex', path: '/' });
  await move({ kind: 'yandex', path: '/a' });
  await move({ kind: 'space', spaceId: 's' });
  await move({ kind: 'space', spaceId: 's', folderId: 'a' });
  await move({ kind: 'gallery' });
  gallery.value = 'albums';
  await nextTick();
  expect(animate).toHaveBeenCalledTimes(9);
  expect(cancel).toHaveBeenCalledTimes(8);
  wrapper.unmount();
  expect(cancel).toHaveBeenCalledTimes(9);
});

it.each([true, false])('respects reduced motion and preserves legacy folder behavior with flag %s', async enabled => {
  const { wrapper, animate, move } = setup(enabled, enabled);
  await move({ kind: 'folder', folderId: 'a' });
  expect(animate).not.toHaveBeenCalled();
  expect(wrapper.vm.navDirection).toBe(enabled ? 'none' : 'forward');
  wrapper.unmount();
});
