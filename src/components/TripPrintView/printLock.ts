/**
 * Page-level state while the print view is open: a class on <html> that scopes the print-only
 * hiding rules, and `inert` on the app root so the ledger is unreachable by assistive tech,
 * reader mode and copy. Reference-counted so StrictMode double effects and nested opens are safe.
 */
export const PRINT_OPEN_CLASS = 'print-view-open';

let classCount = 0;
const inertLocks = new Map<HTMLElement, { count: number; hadInert: boolean }>();

/** The element holding the app (outside the modal portal, which is a direct child of body). */
export function findAppRoot(): HTMLElement | null {
  return document.getElementById('root');
}

/** Returns a release function that undoes exactly this acquisition. */
export function acquirePrintLock(root: HTMLElement | null = findAppRoot()): () => void {
  const html = document.documentElement;
  classCount += 1;
  html.classList.add(PRINT_OPEN_CLASS);

  let lock = root ? inertLocks.get(root) : undefined;
  if (root) {
    if (!lock) {
      lock = { count: 0, hadInert: root.hasAttribute('inert') };
      inertLocks.set(root, lock);
    }
    lock.count += 1;
    root.setAttribute('inert', '');
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    classCount = Math.max(0, classCount - 1);
    if (classCount === 0) html.classList.remove(PRINT_OPEN_CLASS);
    if (root && lock) {
      lock.count -= 1;
      if (lock.count === 0) {
        if (!lock.hadInert) root.removeAttribute('inert');
        inertLocks.delete(root);
      }
    }
  };
}
