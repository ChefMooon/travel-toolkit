export type HydratableStore = {
  persist: {
    hasHydrated(): boolean;
    onFinishHydration(listener: (state: never) => void): () => void;
  };
};

const registeredStores = new Set<HydratableStore>();

export function registerHydration(store: HydratableStore): void {
  registeredStores.add(store);
}

export function areStoresHydrated(): boolean {
  return [...registeredStores].every((store) => store.persist.hasHydrated());
}

export function whenStoresHydrated(): Promise<void> {
  const pending = [...registeredStores].filter((store) => !store.persist.hasHydrated());
  if (pending.length === 0) return Promise.resolve();

  return new Promise((resolve) => {
    let remaining = pending.length;
    const done = () => {
      remaining -= 1;
      if (remaining === 0) resolve();
    };
    for (const store of pending) store.persist.onFinishHydration(done);
  });
}

export function resetHydrationRegistry(): void {
  registeredStores.clear();
}
