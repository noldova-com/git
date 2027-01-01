/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { type GitOperation, type GitRemote, GitStatus, type StatusEntry, StatusUpstream } from "@noldova/git.protocol";

export class ParsedStatus {
  public readonly branch: string | null;
  public readonly head: string | null;
  public readonly upstream: StatusUpstream | null;
  public readonly entries: readonly StatusEntry[];
  public readonly truncated: boolean;
  // The version the index holds of each file changed in the working folder, and the versions of each file in conflict, by its path's key, or null for one `git add -N` marked.
  public readonly versions: ReadonlyMap<string, string | null>;
  // The version the index holds of each staged file, of a renamed one under its old path too, and the versions of each file in conflict, by its path's key.
  public readonly staged: ReadonlyMap<string, string>;

  public constructor(branch: string | null, head: string | null, upstream: StatusUpstream | null, entries: readonly StatusEntry[], truncated: boolean,
    versions: ReadonlyMap<string, string | null> = new Map(), staged: ReadonlyMap<string, string> = new Map()) {
    this.branch = branch;
    this.head = head;
    this.upstream = upstream;
    this.entries = entries;
    this.truncated = truncated;
    this.versions = versions;
    this.staged = staged;
  }

  public toStatus(
    entries: readonly StatusEntry[],
    fingerprint: string,
    operation: GitOperation | null,
    remote: GitRemote | null,
    uncheckedLfsFiles: number,
    upstreamId: string | null,
    fetchedAt: string | null,
    repository: string | null = null): GitStatus {
    const upstream = Object.isNull(this.upstream) ? null : new StatusUpstream(this.upstream.name, this.upstream.ahead, this.upstream.behind, this.upstream.gone, upstreamId);
    return new GitStatus(this.branch, this.head, upstream, entries, this.truncated, fingerprint, operation, remote, uncheckedLfsFiles, fetchedAt, false, undefined,
      repository);
  }
}
