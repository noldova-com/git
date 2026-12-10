/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// One running stage a person may cancel: the stage stops before its next run of git, never during one, so git is never stopped and leaves no lock.
export class StageCancel {
  public readonly key: string;
  private cancelled: boolean = false;

  public constructor(key: string) {
    this.key = key;
  }

  public get isCancelled(): boolean {
    return this.cancelled;
  }

  public cancel(): void {
    this.cancelled = true;
  }
}

export class StageCancels {
  private readonly running: Set<StageCancel> = new Set();

  public async runAsync<T>(cancel: StageCancel, run: () => Promise<T>): Promise<T> {
    this.running.add(cancel);
    try {
      return await run();
    } finally {
      this.running.delete(cancel);
    }
  }

  public cancel(key: string): void {
    for (const cancel of this.running)
      if (cancel.key === key)
        cancel.cancel();
  }
}
