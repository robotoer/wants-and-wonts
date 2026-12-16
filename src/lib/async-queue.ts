/**
 * A FIFO async task queue that runs one task at a time and isolates rejections
 * so a failed task never wedges subsequent queued work.
 */
export type AsyncQueue = <T>(work: () => Promise<T>) => Promise<T>;

export const createAsyncQueue = (): AsyncQueue => {
  let tail: Promise<unknown> = Promise.resolve();
  return <T,>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  };
};
