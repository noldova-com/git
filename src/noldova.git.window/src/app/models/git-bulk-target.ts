/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitRemote } from "@noldova/git.protocol";

// A repository of an action over several, with what it showed when the action was chosen, and, for a push, the mark of the addresses it goes to.
export class GitBulkTarget {
  public readonly folder: string;
  public readonly repository: string;
  public readonly branch: string | null;
  public readonly upstream: string | null;
  public readonly remote: GitRemote | null;
  public readonly head: string | null;
  public readonly destination: string | null;

  public constructor(folder: string, repository: string, branch: string | null, upstream: string | null, remote: GitRemote | null, head: string | null = null,
    destination: string | null = null) {
    this.folder = folder;
    this.repository = repository;
    this.branch = branch;
    this.upstream = upstream;
    this.remote = remote;
    this.head = head;
    this.destination = destination;
  }

  public withDestination(destination: string): GitBulkTarget {
    return new GitBulkTarget(this.folder, this.repository, this.branch, this.upstream, this.remote, this.head, destination);
  }
}
