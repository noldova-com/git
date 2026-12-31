/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostActorsCheck, HostRepositoryEvents, RepositoryEventKind } from "@noldova/git.hosting.protocol";

export interface IGitHubRepositoryEvents {
  waitForSignInsAsync(signal: AbortSignal): Promise<void>;
  readAsync(host: string, path: string, kind: RepositoryEventKind, since: string | null, signal: AbortSignal): Promise<HostRepositoryEvents>;
  checkActorsAsync(host: string, path: string, repositoryId: string, accountId: string, actorIds: readonly string[], signal: AbortSignal): Promise<HostActorsCheck>;
}
