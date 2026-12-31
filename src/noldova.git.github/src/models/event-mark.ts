/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";
import type { RepositoryEventKind } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";
import type { FoundEvent } from "./found-event.ts";
import type { FoundEvents } from "./found-events.ts";

export class EventMark {
  public readonly repositoryId: number;
  // Null in a place from before places named their account.
  public readonly accountId: number | null;
  public readonly from: number;
  public readonly page: number;
  public readonly readTo: number;
  private readonly seen: ReadonlyMap<string, number>;
  // The seen results of checks that no longer stood when they were read last.
  private readonly reopened: ReadonlySet<string>;

  public constructor(repositoryId: number, accountId: number | null, from: number, seen: ReadonlyMap<string, number>, page: number = 1, readTo: number = 0,
    reopened: ReadonlySet<string> = new Set()) {
    this.repositoryId = repositoryId;
    this.accountId = accountId;
    this.from = from;
    this.seen = seen;
    this.page = page;
    this.readTo = readTo;
    this.reopened = reopened;
  }

  public static parse(text: string): EventMark | null {
    try {
      const reader: JsonReader = JsonReader.fromValue(JSON.parse(text));
      const seen: readonly JsonReader[] = reader.readObjectArray(Resources.seenField);
      return new EventMark(reader.readInteger(Resources.repositoryIdField),
        reader.hasField(Resources.accountIdField) ? reader.readInteger(Resources.accountIdField) : null, reader.readInteger(Resources.fromField),
        new Map(seen.map(t => [t.readNonBlankString(Resources.idField), t.readInteger(Resources.atField)])),
        reader.readInteger(Resources.pageField), reader.readInteger(Resources.readToField),
        new Set(seen.filter(t => t.hasField(Resources.isReopenedField)).map(t => t.readNonBlankString(Resources.idField))));
    }
    catch {
      return null;
    }
  }

  public static startAt(repositoryId: number, accountId: number, from: number, events: readonly FoundEvent[]): EventMark {
    return new EventMark(repositoryId, accountId, from, new Map(events.filter(t => t.happenedAt >= from).map(t => [t.key, t.happenedAt])));
  }

  public withAccount(accountId: number): EventMark {
    return new EventMark(this.repositoryId, accountId, this.from, this.seen, this.page, this.readTo, this.reopened);
  }

  // An event seen before is new again once it came about anew, or, when it no longer stood in between, once it is back.
  public isNew(event: FoundEvent): boolean {
    const changedAt: number = this.reopened.has(event.key) ? event.happenedAt : event.renewedAt;
    return event.happenedAt >= this.from && changedAt > (this.seen.get(event.key) ?? -1);
  }

  public afterItems(events: readonly FoundEvent[], waitingFrom: number | null): EventMark {
    const seen: ReadonlyMap<string, number> = this.seenWith(events);
    const oldestKept: number = [...seen.values()].toSorted((a, b) => b - a)[Resources.seenEvents - 1] ?? this.from;
    const from: number = Math.max(this.from, Math.min(oldestKept, waitingFrom ?? oldestKept));
    return new EventMark(this.repositoryId, this.accountId, from, new Map([...seen].filter(t => t[1] >= from)));
  }

  // Keeps the results from before this place began as seen too, though they are never answered.
  public afterChecks(answered: readonly FoundEvent[], kind: RepositoryEventKind, found: FoundEvents): EventMark {
    const old: readonly FoundEvent[] = found.commits.map(t => t.result).filter(t => !Object.isNull(t))
      .filter(t => t.kind === kind && t.happenedAt < this.from && !this.seen.has(t.key)).slice(0, Math.max(0, Resources.seenOldResults - this.seen.size));
    const keys: ReadonlySet<string> = new Set(answered.map(t => t.key));
    const reopened: readonly string[] = found.commits.filter(t => t.reopens(kind)).map(t => t.key);
    return new EventMark(this.repositoryId, this.accountId, this.from, this.seenWith([...old, ...answered]), found.page, found.readTo,
      new Set([...this.reopened, ...reopened].filter(t => !keys.has(t))));
  }

  public toText(): string {
    return JSON.stringify({
      [Resources.repositoryIdField]: this.repositoryId,
      [Resources.accountIdField]: this.accountId,
      [Resources.fromField]: this.from,
      [Resources.pageField]: this.page,
      [Resources.readToField]: this.readTo,
      [Resources.seenField]: [...this.seen].map(([id, at]) => ({ [Resources.idField]: id, [Resources.atField]: at,
        ...this.reopened.has(id) ? { [Resources.isReopenedField]: true } : {} }))
    });
  }

  private seenWith(events: readonly FoundEvent[]): ReadonlyMap<string, number> {
    return new Map([...this.seen, ...events.map(t => [t.key, t.happenedAt] as const)]);
  }
}
