import type { McpTokenAction, McpTokenResourceType, McpTokenScopeInput } from '../../api/client';
import type { useI18n } from '../../composables/useI18n';

type MessageKey = Parameters<ReturnType<typeof useI18n>['t']>[0];

export const ACTIONS: { key: McpTokenAction; label: MessageKey; hint?: MessageKey }[] = [
  { key: 'read', label: 'mcpActionRead', hint: 'mcpActionReadHint' },
  { key: 'edit', label: 'mcpActionEdit' },
  { key: 'create', label: 'mcpActionCreate' },
  { key: 'delete', label: 'mcpActionDelete', hint: 'mcpActionDeleteHint' },
  { key: 'share', label: 'mcpActionShare', hint: 'mcpActionShareHint' },
];

export interface McpAccess {
  actions: McpTokenAction[];
  scopeKind: 'all' | 'limited';
  folders: string[];
  resources: { type: McpTokenResourceType; id: string }[];
  days: number;
}

export function newAccess(actions: McpTokenAction[] = []): McpAccess {
  return { actions, scopeKind: 'all', folders: [], resources: [], days: 30 };
}

export function accessGrant(value: McpAccess) {
  if (value.scopeKind === 'limited' && !value.folders.length && !value.resources.length) return null;
  const scope: McpTokenScopeInput = value.scopeKind === 'all'
    ? { kind: 'all' }
    : { kind: 'limited', folders: [...value.folders], resources: value.resources.map((r) => ({ ...r })) };
  const actions: McpTokenAction[] = ['read', ...value.actions];
  return { actions, scope, expiresInDays: value.days };
}
