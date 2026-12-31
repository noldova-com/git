/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import type { FoundEvent } from "./found-event.ts";

export class EventMark {
  public readonly repositoryId: number;
  // Null in a place from before places named their account.
  public readonly accountId: number | null;
  public readonly from: number;
  public readonly page: number;
  public readonly readTo: number;
  private readonly seen: ReadonlyMap<string, number>;

  public constructor(repositoryId: number, accountId: number | null, from: number, seen: ReadonlyMap<string, number>, page: number = 1, readTo: number = 0) {
    this.repositoryId = repositoryId;
    this.accountId = accountId;
    this.from = from;
    this.seen = seen;
    this.page = page;
    this.readTo = readTo;
  }

  public static parse(text: string): EventMark | null {
    try {
      const reader: JsonReader = JsonReader.fromValue(JSON.parse(text));
      return new EventMark(reader.readInteger(Resources.repositoryIdField),
        reader.hasField(Resources.accountIdField) ? reader.readInteger(Resources.accountIdField) : null, reader.readInteger(Resources.fromField),
        new Map(reader.readObjectArray(Resources.seenField).map(t => [t.readNonBlankString(Resources.idField), t.readInteger(Resources.atField)])),
        reader.readInteger(Resources.pageField), reader.readInteger(Resources.readToField));
    }
    catch {
      return null;
    }
  }

  public static startAt(repositoryId: number, accountId: number, from: number, events: readonly FoundEvent[]): EventMark {
    return new EventMark(repositoryId, accountId, from, new Map(events.filter(t => t.happenedAt >= from).map(t => [t.key, t.happenedAt])));
  }

  public withAccount(accountId: number): EventMark {
    return new EventMark(this.repositoryId, accountId, this.from, this.seen, this.page, this.readTo);
  }

  public isNew(event: FoundEvent): boolean {
    return event.happenedAt >= Math.max(this.from, (this.seen.get(event.key) ?? 0) + 1);
  }

  public afterItems(events: readonly FoundEvent[], waitingFrom: number | null): EventMark {
    const seen: ReadonlyMap<string, number> = this.seenWith(events);
    const oldestKept: number = [...seen.values()].toSorted((a, b) => b - a)[Resources.seenEvents - 1] ?? this.from;
    const from: number = Math.max(this.from, Math.min(oldestKept, waitingFrom ?? oldestKept));
    return new EventMark(this.repositoryId, this.accountId, from, new Map([...seen].filter(t => t[1] >= from)));
  }

  public afterChecks(events: readonly FoundEvent[], page: number, readTo: number): EventMark {
    return new EventMark(this.repositoryId, this.accountId, this.from, this.seenWith(events), page, readTo);
  }

  public toText(): string {
    return JSON.stringify({
      [Resources.repositoryIdField]: this.repositoryId,
      [Resources.accountIdField]: this.accountId,
      [Resources.fromField]: this.from,
      [Resources.pageField]: this.page,
      [Resources.readToField]: this.readTo,
      [Resources.seenField]: [...this.seen].map(([id, at]) => ({ [Resources.idField]: id, [Resources.atField]: at }))
    });
  }

  private seenWith(events: readonly FoundEvent[]): ReadonlyMap<string, number> {
    return new Map([...this.seen, ...events.map(t => [t.key, t.happenedAt] as const)]);
  }
}
