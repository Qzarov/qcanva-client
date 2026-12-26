// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../composables/useI18n';
import { ApiError } from './client';
import { parseUploadAnswer } from './drive';
import { hubRefusalMessage } from './hub-errors';

const body = (code: string) => ({ code, message: 'raw English from the hub' });
const caught = (status: number, code: string): ApiError => {
  try { parseUploadAnswer(status, JSON.stringify(body(code))); } catch (e) { return e as ApiError; }
  throw new Error('did not throw');
};

describe('hub refusals in plain words', () => {
  beforeEach(() => useI18n().setLocale('ru'));

  it('409 hub_rule_device_only says the files come only from a device', () => {
    const err = caught(409, 'hub_rule_device_only');
    expect(err.message).toContain('не хранится на Q Hub');
    expect(err.message).toContain('только с устройства');
    useI18n().setLocale('en');
    expect(caught(409, 'hub_rule_device_only').message).toContain('only from a device');
  });

  it.each([
    [409, 'hub_rule_active', 'не хранится на Q Hub'],
    [409, 'folder_shared', 'открыт доступ'],
    [503, 'hub_drop_in_progress', 'Q Hub сейчас освобождает место для этого файла. Это занимает до 30 минут, повторите позже'],
  ])('%i %s is a sentence, not a code', (status, code, part) => {
    const err = caught(status, code);
    expect(err.message).toContain(part);
    expect(err.message).not.toContain(code);
    expect(hubRefusalMessage(err)).toBe(err.message);
  });

  it('does not say which folder has the rule: it may be a subfolder or the source folder', () => {
    expect(caught(409, 'hub_rule_active').message).not.toContain('Эта папка');
    expect(caught(409, 'hub_rule_active').message).toContain('у папки с этим правилом');
    useI18n().setLocale('en');
    expect(caught(409, 'hub_rule_active').message).not.toContain('This folder');
    expect(caught(503, 'hub_drop_in_progress').message).toContain('up to 30 minutes');
  });

  it('is null for anything else', () => {
    expect(hubRefusalMessage(new ApiError(409, 'x', { code: 'name_taken' }))).toBeNull();
    expect(hubRefusalMessage(new Error('x'))).toBeNull();
  });
});
