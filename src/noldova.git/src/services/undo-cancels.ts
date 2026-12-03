/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Failure, FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";

// One running undo a person may cancel: the cancel stops it only until it starts writing, so an undo never stops part way through what it writes.
export class UndoCancel {
  public readonly key: string;
  public readonly reason: MethodFailureException = new MethodFailureException(new Failure(DesktopCode.Cancelled, Resources.undoCancelled));
  private readonly controller: AbortController = new AbortController();
  private readonly onWriting: () => void;
  private writing: boolean = false;

  public constructor(key: string, onWriting: () => void) {
    this.key = key;
    this.onWriting = onWriting;
  }

  public get signal(): AbortSignal {
    return this.controller.signal;
  }

  public get isCancelled(): boolean {
    return this.controller.signal.aborted;
  }

  public cancel(): void {
    if (!this.writing)
      this.controller.abort(this.reason);
  }

  // Called just before the undo's first write: refuses to write once cancelled, and from then on ignores a cancel.
  public beginWriting(): void {
    if (this.isCancelled)
      throw this.reason;
    this.writing = true;
    this.onWriting();
  }
}

export class UndoCancels {
  private readonly running: Set<UndoCancel> = new Set();

  public async runAsync<T>(cancel: UndoCancel, run: () => Promise<T>): Promise<T> {
    this.running.add(cancel);
    try {
      return await run();
    } catch (error) {
      throw cancel.isCancelled ? cancel.reason : error;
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
