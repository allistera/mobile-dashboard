export function createOptimisticCommandRunner(setError) {
  const commandVersions = new Map();

  return async function runOptimisticCommand({
    keys,
    execute,
    rollback,
    cancellationMessage = "Command cancelled.",
    failureMessage = "Command failed.",
  }) {
    const versions = new Map(
      keys.map((key) => {
        const version = (commandVersions.get(key) ?? 0) + 1;
        commandVersions.set(key, version);
        return [key, version];
      }),
    );
    setError("");

    const latestKeys = () =>
      new Set(
        [...versions]
          .filter(([key, version]) => commandVersions.get(key) === version)
          .map(([key]) => key),
      );
    const restore = (message) => {
      const currentKeys = latestKeys();
      if (!currentKeys.size) return;
      rollback?.(currentKeys);
      setError(message);
    };

    try {
      const result = await execute();
      if (result?.cancelled) restore(cancellationMessage);
      return result;
    } catch (err) {
      const message = err?.message ?? failureMessage;
      restore(message);
      return { error: message };
    }
  };
}
