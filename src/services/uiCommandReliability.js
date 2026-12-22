/* Runs optimistic writes. Each write names the controls (`keys`) it changes
   and how to undo itself. An undo restores what the control showed before that
   write, which may itself be a guess from an earlier write that also failed,
   so failed writes are undone newest first until one that is still pending or
   that Home Assistant accepted. */
export function createOptimisticCommandRunner(setError) {
  const history = new Map(); // key → its unsettled and failed writes, oldest first
  const latest = new Map(); // key → the newest write
  let sequence = 0;

  /* Undo the failed writes at the end of `key`'s history. */
  const undoFailed = (key, undone) => {
    const writes = history.get(key) ?? [];
    while (writes.at(-1)?.failed) {
      const write = writes.pop();
      undone.set(write, (undone.get(write) ?? new Set()).add(key));
    }
  };

  return async function runOptimisticCommand({
    keys,
    execute,
    rollback,
    cancellationMessage = "Command cancelled.",
    failureMessage = "Command failed.",
  }) {
    const write = { rollback, failed: false, sequence: ++sequence };
    for (const key of keys) {
      history.set(key, [...(history.get(key) ?? []), write]);
      latest.set(key, write);
    }
    setError("");

    const settle = () => {
      // an accepted write supersedes everything before it
      for (const key of keys) {
        const writes = history.get(key) ?? [];
        const index = writes.indexOf(write);
        if (index >= 0) history.set(key, writes.slice(index + 1));
      }
    };
    const restore = (message) => {
      write.failed = true;
      const undone = new Map(); // write → the keys to undo
      for (const key of keys) undoFailed(key, undone);
      const newestFirst = [...undone].sort(([a], [b]) => b.sequence - a.sequence);
      for (const [failed, failedKeys] of newestFirst) failed.rollback?.(failedKeys);
      if (keys.some((key) => latest.get(key) === write)) setError(message);
    };

    try {
      const result = await execute();
      if (result?.cancelled) restore(cancellationMessage);
      else settle();
      return result;
    } catch (err) {
      const message = err?.message ?? failureMessage;
      restore(message);
      return { error: message };
    }
  };
}
