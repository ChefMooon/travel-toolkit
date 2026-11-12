import type { StoreId } from './keys';
import type { StoreScope, SyncScope } from './types';

const storeScopes: Partial<Record<StoreId, StoreScope>> = {};

export function registerStoreScope(id: StoreId, scope: StoreScope): void {
  storeScopes[id] = typeof scope === 'string' ? scope : { ...scope };
}

export function getStoreScopes(): Partial<Record<StoreId, StoreScope>> {
  return Object.fromEntries(
    Object.entries(storeScopes).map(([id, scope]) => [id, typeof scope === 'string' ? scope : { ...scope }]),
  ) as Partial<Record<StoreId, StoreScope>>;
}

export function pickByScope(
  id: StoreId,
  state: Record<string, unknown>,
  scope: SyncScope,
): Record<string, unknown> {
  const registered = storeScopes[id];
  if (typeof registered === 'string') {
    return registered === scope ? { ...state } : {};
  }

  const selected: Record<string, unknown> = {};
  for (const [field, fieldScope] of Object.entries(registered ?? {})) {
    if (fieldScope === scope && field in state) selected[field] = state[field];
  }
  return selected;
}
