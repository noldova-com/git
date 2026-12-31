/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { RepositoryEventKind } from "@noldova/git.hosting.protocol";

import type { FoundEvent } from "./found-event.ts";

// What the checks of a pull request's newest commit say: their result, or null while they have none.
export class CommitChecks {
  public readonly key: string;
  public readonly result: FoundEvent | null;

  public constructor(key: string, result: FoundEvent | null) {
    this.key = key;
    this.result = result;
  }

  // Whether an earlier result of this kind no longer stands: a failed one once nothing failed is left, a passed one once something failed.
  public reopens(kind: RepositoryEventKind): boolean {
    return (this.result?.kind === RepositoryEventKind.ChecksFailed) !== (kind === RepositoryEventKind.ChecksFailed);
  }
}
