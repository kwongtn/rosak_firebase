/**
 * Runs `worker` over `items` with at most `limit` running at once, starts the next item the moment
 * one finishes, and resolves once every item has been tried. A worker that throws never stops the
 * others and never rejects the call: the errors come back, in the order they happened. That is the
 * default of `@supercharge/promise-pool`, which the photo upload queue used before this.
 *
 * `limit` is checked, not clamped: a limit of 0 or NaN would start no worker, and the caller would
 * silently drop every item.
 */
export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<unknown[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`The concurrency limit must be a whole number of 1 or more, not ${limit}`);
  }
  const errors: unknown[] = [];
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await worker(item);
      } catch (err) {
        errors.push(err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return errors;
}
