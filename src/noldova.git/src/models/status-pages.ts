/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitStatus, GitStatusEntries, type StatusEntry } from "@noldova/git.protocol";

import { StatusPageMovedException } from "../exceptions/status-page-moved.exception.ts";
import { Resources } from "../resources.ts";

export class StatusPages {
  private readonly held: Map<string, GitStatus> = new Map<string, GitStatus>();
  private readonly characters: number;

  public constructor(characters: number = Resources.statusPageCharacters) {
    this.characters = characters;
  }

  public firstOf(top: string, status: GitStatus): GitStatus {
    const page = this.pageOf(status.entries, 0);
    if (!page.more) {
      this.held.delete(top);

      return status;
    }
    this.held.set(top, status);

    return new GitStatus(status.branch, status.head, status.upstream, page.entries, status.truncated, status.fingerprint, status.operation, status.remote,
      status.uncheckedLfsFiles, status.fetchedAt, true);
  }

  public pageAt(top: string, fingerprint: string, skip: number): GitStatusEntries {
    const status = this.held.get(top);
    if (Object.isUndefined(status) || status.fingerprint !== fingerprint || skip > status.entries.length)
      throw new StatusPageMovedException();
    const page = this.pageOf(status.entries, skip);
    if (!page.more)
      this.held.delete(top);

    return page;
  }

  private pageOf(entries: readonly StatusEntry[], skip: number): GitStatusEntries {
    let end = skip;
    let size = 0;
    for (const entry of entries.slice(skip)) {
      size += JSON.stringify(entry.toJson()).length + 1;
      if (size > this.characters && end > skip)
        break;
      end++;
    }

    return new GitStatusEntries(entries.slice(skip, end), end < entries.length);
  }
}
