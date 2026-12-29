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
  public readonly from: number;
  public readonly readTo: number;
  private readonly seen: ReadonlyMap<string, number>;

  public constructor(repositoryId: number, from: number, seen: ReadonlyMap<string, number>, readTo: number = 0) {
    this.repositoryId = repositoryId;
    this.from = from;
    this.seen = seen;
    this.readTo = readTo;
  }

  public static parse(text: string): EventMark | null {
    try {
      const reader: JsonReader = JsonReader.fromValue(JSON.parse(text));
      return new EventMark(reader.readInteger(Resources.repositoryIdField), reader.readInteger(Resources.fromField),
        new Map(reader.readObjectArray(Resources.seenField).map(t => [t.readNonBlankString(Resources.idField), t.readInteger(Resources.atField)])),
        reader.readInteger(Resources.readToField));
    }
    catch {
      return null;
    }
  }

  public static startAt(repositoryId: number, from: number, events: readonly FoundEvent[]): EventMark {
    return new EventMark(repositoryId, from, new Map(events.filter(t => t.happenedAt >= from).map(t => [t.id, t.happenedAt])));
  }

  public isNew(event: FoundEvent): boolean {
    return event.happenedAt >= this.from && !this.seen.has(event.id);
  }

  public after(events: readonly FoundEvent[], isAll: boolean, readTo: number): EventMark {
    const seen: readonly (readonly [string, number])[] = [...this.seen, ...events.map(t => [t.id, t.happenedAt] as const)].toSorted((a, b) => a[1] - b[1]);
    const dropped: number | undefined = seen.at(-Resources.seenEvents - 1)?.[1];
    if (!isAll || readTo > 0 || Object.isUndefined(dropped))
      return new EventMark(this.repositoryId, this.from, new Map(seen), isAll ? readTo : this.readTo);
    return new EventMark(this.repositoryId, dropped + 1, new Map(seen.filter(t => t[1] > dropped)));
  }

  public toText(): string {
    return JSON.stringify({
      [Resources.repositoryIdField]: this.repositoryId,
      [Resources.fromField]: this.from,
      [Resources.readToField]: this.readTo,
      [Resources.seenField]: [...this.seen].map(([id, at]) => ({ [Resources.idField]: id, [Resources.atField]: at }))
    });
  }
}
