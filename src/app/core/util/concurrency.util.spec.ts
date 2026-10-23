import { runWithConcurrency } from "./concurrency.util";

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets pending promise continuations run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("runWithConcurrency", () => {
  it("runs every item once, in order, and resolves with no errors", async () => {
    const seen: number[] = [];

    const errors = await runWithConcurrency([1, 2, 3, 4], 2, async (item) => {
      seen.push(item);
    });

    expect(seen).toEqual([1, 2, 3, 4]);
    expect(errors).toEqual([]);
  });

  it("resolves at once for an empty list", async () => {
    const worker = vi.fn();

    await expect(runWithConcurrency([], 3, worker)).resolves.toEqual([]);
    expect(worker).not.toHaveBeenCalled();
  });

  it("never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const gates = [1, 2, 3, 4, 5].map(() => deferred());

    const done = runWithConcurrency(gates, 2, async (gate) => {
      running += 1;
      peak = Math.max(peak, running);
      await gate.promise;
      running -= 1;
    });
    for (const gate of gates) {
      await settle();
      gate.resolve();
    }
    await done;

    expect(peak).toBe(2);
  });

  it("starts the next item as soon as one finishes, without waiting for the rest of a batch", async () => {
    const started: string[] = [];
    const gates = { a: deferred(), b: deferred(), c: deferred() };

    const done = runWithConcurrency(["a", "b", "c"] as const, 2, async (name) => {
      started.push(name);
      await gates[name].promise;
    });
    await settle();
    expect(started).toEqual(["a", "b"]);

    gates.a.resolve();
    await settle();
    // "b" is still running: "c" took the slot "a" freed.
    expect(started).toEqual(["a", "b", "c"]);

    gates.b.resolve();
    gates.c.resolve();
    await done;
  });

  it("runs everything when the limit is larger than the list", async () => {
    const worker = vi.fn().mockResolvedValue(undefined);

    await runWithConcurrency([1, 2], 10, worker);

    expect(worker).toHaveBeenCalledTimes(2);
  });

  it("runs one at a time with a limit of 1", async () => {
    let running = 0;
    let peak = 0;

    await runWithConcurrency([1, 2, 3], 1, async () => {
      running += 1;
      peak = Math.max(peak, running);
      await settle();
      running -= 1;
    });

    expect(peak).toBe(1);
  });

  it("keeps going after a worker throws, and returns the errors in the order they happened", async () => {
    const seen: number[] = [];
    const first = new Error("first");
    const second = new Error("second");

    const errors = await runWithConcurrency([1, 2, 3, 4], 1, async (item) => {
      seen.push(item);
      if (item === 2) throw first;
      if (item === 4) throw second;
    });

    expect(seen).toEqual([1, 2, 3, 4]);
    expect(errors).toEqual([first, second]);
  });

  it("collects a rejection that is not an Error as it is", async () => {
    const errors = await runWithConcurrency([1], 1, () => Promise.reject("plain string"));

    expect(errors).toEqual(["plain string"]);
  });

  it.each([0, -1, 1.5, NaN, Infinity])(
    "rejects a limit of %s instead of dropping the items",
    async (limit) => {
      const worker = vi.fn();

      await expect(runWithConcurrency([1, 2], limit, worker)).rejects.toThrow(RangeError);
      expect(worker).not.toHaveBeenCalled();
    },
  );
});
