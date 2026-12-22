/* Ignores Home Assistant readings of a control for a moment after the user
   changes it, so a slow poll can't visibly undo the edit. A reading ignored
   this way may be the only notice of the real state (a push isn't repeated,
   and live views reconcile only every few minutes), so ignoring one also
   books a fresh read for when the window closes. */
export const EDIT_GUARD_MS = 6000;

export function createEditGuard(ms = EDIT_GUARD_MS) {
  const editedAt = new Map(); // key → time of the last local edit
  const rereads = new Map(); // key → timer for the read booked by `blocks`

  return {
    /* The user just changed `key`. */
    touch(key) {
      editedAt.set(key, Date.now());
    },
    /* The edit was abandoned: accept readings again at once. */
    clear(key) {
      editedAt.delete(key);
    },
    /* Whether a reading of `key` must be ignored; if so, `reread` runs once
       the window has closed. */
    blocks(key, reread) {
      const remaining = (editedAt.get(key) ?? -Infinity) + ms - Date.now();
      if (remaining <= 0) return false;
      if (!rereads.has(key)) {
        const timer = setTimeout(() => {
          rereads.delete(key);
          reread();
        }, remaining);
        rereads.set(key, timer);
      }
      return true;
    },
    /* Drop booked reads (the owning view is going away). */
    dispose() {
      for (const timer of rereads.values()) clearTimeout(timer);
      rereads.clear();
    },
  };
}
