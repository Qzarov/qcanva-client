// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import DashboardAddDialog from './DashboardAddDialog.vue';
import WinterDialogDecor from './WinterDialogDecor.vue';

it('remembers when the winter decoration is disabled and allows re-enabling it', async () => {
  const open = () => mount(DashboardAddDialog, { props: { folders: [] } });
  const first = open();
  expect(first.findComponent(WinterDialogDecor).exists()).toBe(true);
  await first.get('.winter-toggle').trigger('click');
  expect(first.findComponent(WinterDialogDecor).exists()).toBe(false);
  expect(localStorage.getItem('qcanva.winterTheme')).toBe('off');
  first.unmount();

  const reopened = open();
  const toggle = reopened.get('.winter-toggle');
  expect(toggle.attributes('aria-pressed')).toBe('false');
  expect(reopened.get('[data-add-dialog]').classes()).not.toContain('winter-enabled');
  await toggle.trigger('click');
  expect(toggle.attributes('aria-pressed')).toBe('true');
  expect(reopened.findComponent(WinterDialogDecor).exists()).toBe(true);
  reopened.unmount();
  localStorage.removeItem('qcanva.winterTheme');
});
