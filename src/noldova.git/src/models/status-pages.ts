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
  usedAt: number;
}

// Holds the last statuses read past one page, per folder, so each reader pages through the status it was answered even while later reads, counted or not, come in.
// A status that fits one page means the folder has moved on, and lets them all go; a status no read or page has used for the idle time goes too, and a folder
// with none left, so a repository the view stops reading holds nothing.
export class StatusPages {
  private readonly held: Map<string, IHeldStatus[]> = new Map<string, IHeldStatus[]>();
  private readonly characters: number;
  private readonly kept: number;
  private readonly idle: number;
  private readonly now: () => number;
  private sweep: NodeJS.Timeout | null = null;

  public constructor(characters: number = Resources.statusPageCharacters, kept: number = Resources.statusPagesKept,
    idle: number = Resources.statusPagesIdleMilliseconds, now: () => number = () => Date.now()) {
    this.characters = characters;
    this.kept = kept;
    this.idle = idle;
    this.now = now;
  }

  // The folders that still hold a status, for the tests that check what is let go.
  public get folders(): readonly string[] {
    return [...this.held.keys()];
  }

  public firstOf(top: string, status: GitStatus, counted: boolean): GitStatus {
    this.prune();
    const page = this.pageOf(status.entries, 0);
    if (!page.more) {
      this.held.delete(top);

      return status;
    }
    const held = (this.held.get(top) ?? []).filter(t => t.status.fingerprint !== status.fingerprint || t.counted !== counted);
    held.push({ status, counted, usedAt: this.now() });
    this.held.set(top, held.slice(-this.kept));
    this.schedule();

    return new GitStatus(status.branch, status.head, status.upstream, page.entries, status.truncated, status.fingerprint, status.operation, status.remote,
      status.uncheckedLfsFiles, status.fetchedAt, true);
  }

  // A counted status of the fingerprint answers before an uncounted one: its pages serve a reader of either.
  public pageAt(top: string, fingerprint: string, skip: number): GitStatusEntries {
    this.prune();
    const matching = (this.held.get(top) ?? []).filter(t => t.status.fingerprint === fingerprint);
    const held = matching.findLast(t => t.counted) ?? matching.at(-1);
    if (Object.isUndefined(held) || skip > held.status.entries.length)
      throw new StatusPageMovedException();
    held.usedAt = this.now();

    return this.pageOf(held.status.entries, skip);
  }

  public dispose(): void {
    if (!Object.isNull(this.sweep))
      clearTimeout(this.sweep);
    this.sweep = null;
    this.held.clear();
  }

  private prune(): void {
    const since = this.now() - this.idle;
    for (const [top, held] of [...this.held]) {
      const used = held.filter(t => t.usedAt > since);
      if (used.length === 0)
        this.held.delete(top);
      else
        this.held.set(top, used);
    }
  }

  // One timer at a time, while anything is held, lets an idle status go even when no read comes; it never keeps the process alive.
  private schedule(): void {
    if (!Object.isNull(this.sweep))
      return;
    this.sweep = setTimeout(() => {
      this.sweep = null;
      this.prune();
      if (this.held.size > 0)
        this.schedule();
    }, this.idle);
    this.sweep.unref();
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
