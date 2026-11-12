export type RawRead = { ok: true; value: string | null } | { ok: false };

export function rawGet(key: string): RawRead {
  try {
    return { ok: true, value: window.localStorage.getItem(key) };
  } catch (error) {
    console.error(`Unable to read ${key} from local storage.`, error);
    return { ok: false };
  }
}

export function rawSet(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.error(`Unable to write ${key} to local storage.`, error);
    return false;
  }
}

export function rawRemove(key: string): boolean {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch (error) {
    console.error(`Unable to remove ${key} from local storage.`, error);
    return false;
  }
}
