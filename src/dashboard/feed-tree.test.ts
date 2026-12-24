import { describe, expect, it } from 'vitest';
import { bucketNodes, groupLevel, type FeedTreeNode } from './feed-tree';

const node = (key: string, isBranch = false): FeedTreeNode => ({ key, kind: isBranch ? 'folder' : 'file', name: key, isBranch, raw: null });
const byLetter = (leaves: readonly FeedTreeNode[]) => bucketNodes(leaves, (n) => ({ key: n.name[0]!, title: n.name[0]!.toUpperCase(), pinLast: n.name[0] === 'z' }));

describe('groupLevel', () => {
  it('groups folders and objects alike, pinned groups last', () => {
    const groups = groupLevel([node('adir', true), node('z1'), node('a1')], byLetter);
    expect(groups.map((g) => [g.title, g.nodes.map((n) => n.key)])).toEqual([['A', ['adir', 'a1']], ['Z', ['z1']]]);
  });

  it('gives no headings to a level of Spaces or without a grouping', () => {
    const space = (key: string) => ({ ...node(key, true), heap: true });
    expect(groupLevel([space('s1'), space('s2')], byLetter).map((g) => g.title)).toEqual(['']);
    expect(groupLevel([node('a'), node('b')], () => null).map((g) => g.title)).toEqual(['']);
  });
});
