/** Adding several things to a Space: what went in, what did not, and how to say it. */
import { hubRefusalMessage } from '../api/hub-errors';
import type { MessageKey } from './useI18n';

type Translate = (key: MessageKey) => string;

export interface SpaceAddStep {
  /** How many objects this call adds. */
  count: number;
  run: () => Promise<unknown>;
}

export interface SpaceAddResult {
  added: number;
  failed: number;
  /** The first folder-rule refusal, else the first failure. */
  error: unknown;
}

/** Runs every step: one refusal never stops the others. */
export async function addInSteps(steps: readonly SpaceAddStep[]): Promise<SpaceAddResult> {
  const result: SpaceAddResult = { added: 0, failed: 0, error: null };
  for (const step of steps) {
    try {
      await step.run();
      result.added += step.count;
    } catch (err) {
      result.failed += step.count;
      if (!result.error || (!hubRefusalMessage(result.error) && hubRefusalMessage(err))) result.error = err;
    }
  }
  return result;
}

/** A translated reason: never the hub's own English text. */
export function spaceAddReason(err: unknown, t: Translate): string {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return hubRefusalMessage(err) ?? t(status === 403 || status === 404 ? 'spaceGoneOrNoAccess' : 'spaceActionFailed');
}

export function spaceAddPartialText(added: number, failed: number, reason: string, t: Translate): string {
  return t('spaceAddPartial').replace('{n}', String(added)).replace('{m}', String(failed)).replace('{reason}', reason);
}

export function spaceCreatedEmptyText(reason: string, t: Translate): string {
  return t('spaceCreatedEmpty').replace('{reason}', reason);
}

/** For «new Space, then add»: the sentence when a folder rule refused the add, else null. */
export function refusedNewSpaceText(err: unknown, t: Translate): string | null {
  const refusal = hubRefusalMessage(err);
  return refusal ? spaceCreatedEmptyText(refusal, t) : null;
}
