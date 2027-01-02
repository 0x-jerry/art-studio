export type LatestRunner = {
  trigger: () => Promise<void>;
  isRunning: () => boolean;
};

export function createLatestRunner(worker: () => Promise<void>): LatestRunner {
  let running = false;
  let pending = false;

  async function trigger(): Promise<void> {
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      await worker();
    } finally {
      running = false;
      if (pending) {
        pending = false;
        void trigger();
      }
    }
  }

  return { trigger, isRunning: () => running };
}
