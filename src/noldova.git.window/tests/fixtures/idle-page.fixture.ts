/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HighlighterRegistry } from "@noldova/code.editor";
import { onTestFinished, vi } from "vitest";

import { Wait } from "./wait.fixture.ts";

// A page that is idle only when the test says so, and the languages prepared meanwhile, each until the test ends it.
export class IdlePage {
  public readonly prepared: string[] = [];
  private readonly callbacks: IdleRequestCallback[] = [];
  private readonly ends: (() => void)[] = [];

  private constructor(holdsEach: boolean) {
    const requested = vi.spyOn(window, "requestIdleCallback").mockImplementation(callback => this.callbacks.push(callback));
    const prepared = vi.spyOn(HighlighterRegistry.prototype, "prepareAsync").mockImplementation(language => {
      this.prepared.push(language.id);
      return holdsEach ? new Promise<void>(resolve => this.ends.push(resolve)) : Promise.resolve();
    });
    onTestFinished(() => {
      requested.mockRestore();
      prepared.mockRestore();
    });
  }

  public get waiting(): number {
    return this.callbacks.length;
  }

  public static start(holdsEach: boolean = false): IdlePage {
    return new IdlePage(holdsEach);
  }

  // One idle moment, in which the time runs out after that many looks at it.
  public async beIdleAsync(looks: number = Number.POSITIVE_INFINITY): Promise<void> {
    let left: number = looks;
    this.callbacks.splice(0).forEach(t => t({ didTimeout: false, timeRemaining: () => left-- > 0 ? 1 : 0 }));
    await Wait.drainedAsync();
  }

  public async endAsync(): Promise<void> {
    this.ends.splice(0).forEach(t => t());
    await Wait.drainedAsync();
  }

  public async untilPreparedAsync(count: number): Promise<void> {
    while (this.prepared.length < count)
      await this.beIdleAsync();
  }
}
