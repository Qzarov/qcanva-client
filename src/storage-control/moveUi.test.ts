// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import type { DriveMove } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import { moveCancelError, moveFlagOff, moveOutcomeUnknown, moveStartError, moveStateText } from './moveUi';
import { hubRuleErrorKey } from './hubRuleUi';

// The codes of the hub's docs/api/storage-move.md.
const START = ['same_place', 'root_not_allowed', 'folder_shared', 'move_active', 'source_unavailable', 'target_unavailable', 'device_linked', 'not_enough_copies', 'prerequisite_flag_off', 'quota_would_exceed', 'feature_disabled', 'external_storage_folder'];
const CANCEL = ['already_finished', 'feature_disabled'];
const FAILED = ['target_unavailable', 'target_lost', 'source_unavailable', 'device_linked', 'rules_changed', 'folder_gone', 'folder_shared', 'prerequisite_flag_off'];

const err = (code: string) => new ApiError(409, code, { code });
const failed = (code: string, releaseStarted = false): DriveMove => ({
  id: 'm1', state: 'failed', releaseStarted, error: { code }, from: { kind: 'hub' }, to: { kind: 'device', nodeId: 'pc' },
  progress: { files: 1, bytes: 1, verifiedFiles: 0, verifiedBytes: 0 },
});

describe.each(['ru', 'en'] as const)('move error codes in words (%s)', (locale) => {
  const { t, setLocale } = useI18n();
  beforeEach(() => setLocale(locale));

  it.each(START)('start: %s', (code) => {
    const text = moveStartError(err(code), t);
    expect(text).not.toBe(t('qcMoveErrGeneric'));
    expect(text).not.toContain('_');
  });

  it.each(CANCEL)('cancel: %s', (code) => {
    const text = moveCancelError(err(code), t);
    expect(text).not.toBe(t('qcMoveErrCancel'));
    expect(text).not.toContain('_');
  });

  it.each(FAILED)('failed: %s', (code) => {
    const text = moveStateText(failed(code), t, 'A', 'B');
    expect(text.startsWith(t('qcMoveFailed'))).toBe(false);
    expect(text).not.toContain('_');
    expect(text).not.toContain('{');
  });
});

describe('moveUi', () => {
  const { t, setLocale } = useI18n();
  beforeEach(() => setLocale('ru'));

  it('a deleted folder is not offered for checking', () => {
    expect(moveStateText(failed('folder_gone', true), t, 'A', 'B')).toBe('Перенос остановлен: папку удалили');
  });

  it('not_enough_copies says how many are needed and how many would remain', () => {
    const e = new ApiError(409, 'x', { code: 'not_enough_copies', required: 2, wouldRemain: 1 });
    expect(moveStartError(e, t)).toBe('Этим файлам нужно копий на устройствах: 2, а после переноса осталось бы: 1. Оставьте папку целиком ещё на одном устройстве и повторите');
  });

  it('a switched off feature hides moving', () => {
    expect(moveFlagOff(new ApiError(404, 'x', { code: 'feature_disabled' }))).toBe('all');
  });
});

describe('a cancel with no certain outcome', () => {
  const { t, setLocale } = useI18n();
  beforeEach(() => setLocale('ru'));

  it.each([
    new TypeError('network'), new ApiError(500, 'x'), new ApiError(503, 'x'), new ApiError(408, 'x'), new ApiError(429, 'x'),
  ])('%s is not called a failure', (e) => {
    expect(moveCancelError(e, t)).toBe('Q Hub не ответил: неизвестно, остановлен ли перенос. Карточка покажет, чем кончилось');
  });

  it('a switched off prerequisite is said as moving being off', () => {
    expect(moveCancelError(err('prerequisite_flag_off'), t)).toBe(t('qcMoveOff'));
  });
});

describe('Q Hub is freeing space (503 hub_drop_in_progress)', () => {
  const { t, setLocale } = useI18n();
  const busy = new ApiError(503, 'x', { code: 'hub_drop_in_progress' });
  it('is a definite refusal, said with what did not happen', () => {
    setLocale('ru');
    expect(moveOutcomeUnknown(busy)).toBe(false);
    expect(moveStartError(busy, t)).toBe('Перенос не начат: Q Hub сейчас освобождает место. Повторите через минуту');
    expect(moveCancelError(busy, t)).toBe('Перенос пока не остановлен: Q Hub сейчас освобождает место. Повторите через минуту');
    expect(t(hubRuleErrorKey(busy))).toBe('Настройка не изменена: Q Hub сейчас освобождает место. Повторите через минуту');
    setLocale('en');
    expect(moveStartError(busy, t)).toContain('Try again in a minute');
  });
});

it('a move of a connected Yandex folder to Q Hub is refused in words that name the folder kind', () => {
  const { t, setLocale } = useI18n();
  setLocale('ru');
  expect(moveStartError(err('external_storage_folder'), t)).toBe('Перенести на Q Hub нельзя: в папке есть файлы подключённого Яндекс Диска, а они на Q Hub не попадают');
});
