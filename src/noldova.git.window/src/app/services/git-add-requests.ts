/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, type WritableSignal } from "@angular/core";

import type { GitAddKind } from "../enums/git-add-kind.ts";

export class GitAddRequests {
  private static readonly pending: WritableSignal<GitAddKind | null> = signal<GitAddKind | null>(null);

  public static readonly asked: Signal<GitAddKind | null> = GitAddRequests.pending.asReadonly();

  public static ask(kind: GitAddKind): void {
    GitAddRequests.pending.set(kind);
  }

  public static clear(): void {
    GitAddRequests.pending.set(null);
  }
}
