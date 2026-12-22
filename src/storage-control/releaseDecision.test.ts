// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { confirmText, modeErrorText, releaseDecision } from './releaseDecision';
import { StorageControlError } from './useStorageControl';

const t = (k: string) => ({
  qcUnknownConfirm: 'unknown?', qcWarnOffline: 'off: {names}', qcErrLast: 'last', qcErrChanged: 'changed',
  qcErrPolicy: 'policy', qcErrAccount: 'account', qcErrOther: 'other {msg}',
}[k] ?? k);

describe('releaseDecision', () => {
  it('goes when canRelease is ok', () => expect(releaseDecision({ ok: true })).toEqual({ go: true }));
  it('asks on warn with the offline names', () =>
    expect(releaseDecision({ ok: 'warn', offline: ['A'] })).toEqual({ go: false, ask: 'warn', offline: ['A'] }));
  it('asks on unknown', () =>
    expect(releaseDecision({ ok: false, why: 'unknown' })).toEqual({ go: false, ask: 'unknown', offline: [] }));
  it('refuses the last copy', () =>
    expect(releaseDecision({ ok: false, why: 'last_copy' })).toEqual({ go: false, refuse: 'last_copy' }));
});

describe('confirmText and modeErrorText', () => {
  it('fills the names of the switched-off devices', () => expect(confirmText('warn', ['A', 'B'], t as never)).toBe('off: A, B'));
  it('has its own text for unknown', () => expect(confirmText('unknown', [], t as never)).toBe('unknown?'));
  it.each([
    ['last_copy', 'last'], ['changed_elsewhere', 'changed'], ['policy_unknown', 'policy'], ['account_changed', 'account'],
  ] as const)('maps %s', (code, text) => expect(modeErrorText(new StorageControlError(code, 'x'), t as never)).toBe(text));
  it('falls back to the message', () => {
    expect(modeErrorText(new StorageControlError('unknown_target', 'm'), t as never)).toBe('other m');
    expect(modeErrorText(new Error('boom'), t as never)).toBe('other boom');
  });
});
