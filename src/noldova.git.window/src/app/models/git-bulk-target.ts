/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitPushDestination, GitStatus } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";

// A repository as its row showed it when the person chose the action: what the question says and what the write is held to come from this alone.
export class GitBulkTarget {
  public readonly folder: string;
  public readonly repository: string;
  public readonly status: GitStatus | null;
  public readonly destination: GitPushDestination | null;

  public constructor(folder: string, repository: string, status: GitStatus | null, destination: GitPushDestination | null = null) {
    this.folder = folder;
    this.repository = repository;
    this.status = status;
    this.destination = destination;
  }

  // The branch a push goes to, or null when the branch follows none of its remote.
  public get upstream(): string | null {
    const upstream: string | undefined = this.status?.upstream?.name;
    const remote: string | undefined = this.status?.remote?.name;
    return !Object.isUndefined(upstream) && !Object.isUndefined(remote) && upstream.startsWith(Resources.formatRemotePrefix(remote)) ? upstream : null;
  }

  public withDestination(destination: GitPushDestination): GitBulkTarget {
    return new GitBulkTarget(this.folder, this.repository, this.status, destination);
  }
}
