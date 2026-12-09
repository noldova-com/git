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

interface IHeldStatus {
  readonly status: GitStatus;
  readonly counted: boolean;
}

// Holds the last statuses read past one page, per folder, so each reader pages through the status it was answered even while later reads, counted or not, come in.
// A status that fits one page means the folder has moved on, and lets them all go.
export class StatusPages {
  private readonly held: Map<string, IHeldStatus[]> = new Map<string, IHeldStatus[]>();
  private readonly characters: number;
  private readonly kept: number;

  public constructor(characters: number = Resources.statusPageCharacters, kept: number = Resources.statusPagesKept) {
    this.characters = characters;
    this.kept = kept;
  }

  public firstOf(top: string, status: GitStatus, counted: boolean): GitStatus {
    const page = this.pageOf(status.entries, 0);
    if (!page.more) {
      this.held.delete(top);

      return status;
    }
    const held = (this.held.get(top) ?? []).filter(t => t.status.fingerprint !== status.fingerprint || t.counted !== counted);
    held.push({ status, counted });
    this.held.set(top, held.slice(-this.kept));

    return new GitStatus(status.branch, status.head, status.upstream, page.entries, status.truncated, status.fingerprint, status.operation, status.remote,
      status.uncheckedLfsFiles, status.fetchedAt, true);
  }

  // A counted status of the fingerprint answers before an uncounted one: its pages serve a reader of either.
  public pageAt(top: string, fingerprint: string, skip: number): GitStatusEntries {
    const matching = (this.held.get(top) ?? []).filter(t => t.status.fingerprint === fingerprint);
    const held = matching.findLast(t => t.counted) ?? matching.at(-1);
    if (Object.isUndefined(held) || skip > held.status.entries.length)
      throw new StatusPageMovedException();

    return this.pageOf(held.status.entries, skip);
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
