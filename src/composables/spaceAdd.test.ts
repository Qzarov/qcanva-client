import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { emptySpaceKeeper } from './spaceAdd';

const refused = new ApiError(409, 'Q Hub rule', { code: 'hub_rule_active' });

describe('emptySpaceKeeper', () => {
  let n = 0;
  const create = vi.fn(async () => ({ id: `n${++n}` }));
  let keeper: ReturnType<typeof emptySpaceKeeper>;
  beforeEach(() => { n = 0; create.mockClear(); keeper = emptySpaceKeeper(create); });

  it('reuses the Space a refused add left empty, under the same name only', async () => {
    (await keeper.open('Trip')).failed(refused);
    expect((await keeper.open('Trip')).id).toBe('n1');
    expect((await keeper.open('Other')).id).toBe('n2');
  });

  it('forgets it when the input closes', async () => {
    (await keeper.open('Trip')).failed(refused);
    keeper.drop();
    expect((await keeper.open('Trip')).id).toBe('n2');
  });

  it('a refusal that arrives after the input closed keeps nothing', async () => {
    const pending = await keeper.open('Trip');
    keeper.drop();
    pending.failed(refused);
    expect((await keeper.open('Trip')).id).toBe('n2');
  });

  it('forgets it once something went in, or when it is gone', async () => {
    (await keeper.open('Trip')).failed(refused);
    (await keeper.open('Trip')).filled();
    expect((await keeper.open('Trip')).id).toBe('n2');
    (await keeper.open('Trip')).failed(refused);
    (await keeper.open('Trip')).failed(new ApiError(404, 'no space'));
    expect((await keeper.open('Trip')).id).toBe('n4');
  });
});
