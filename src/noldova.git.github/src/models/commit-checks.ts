/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { RepositoryEventKind } from "@noldova/git.hosting.protocol";

import type { FoundEvent } from "./found-event.ts";

// What the checks of a pull request's newest commit say: their result, or null while one waits or none has a result.
export class CommitChecks {
  public readonly key: string;
  public readonly result: FoundEvent | null;
  private readonly isWaiting: boolean;

  public constructor(key: string, result: FoundEvent | null, isWaiting: boolean) {
    this.key = key;
    this.result = result;
    this.isWaiting = isWaiting;
  }

  // Whether an earlier result of this kind no longer stands.
  public reopens(kind: RepositoryEventKind): boolean {
    return this.isWaiting || !Object.isNull(this.result) && this.result.kind !== kind;
  }
}
