// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DriveItemRow from './DriveItemRow.vue';
import DriveItemCard from './DriveItemCard.vue';

function item(name: string): never {
  return { id: 'x', kind: 'file', name, sizeBytes: 10, mime: 'application/octet-stream' } as never;
}

const cases: Array<[string, unknown, string]> = [
  ['DriveItemRow', DriveItemRow, '.drive-row-name'],
  ['DriveItemCard', DriveItemCard, '.drive-card-name'],
];

describe.each(cases)('%s file names', (_label, component, selector) => {
  it('hides the extension of markdown files only', () => {
    const md = mount(component as never, { props: { item: item('Notes.md') } } as never);
    expect(md.get(selector).text()).toBe('Notes');
    const pdf = mount(component as never, { props: { item: item('contract.pdf') } } as never);
    expect(pdf.get(selector).text()).toBe('contract.pdf');
  });
});
