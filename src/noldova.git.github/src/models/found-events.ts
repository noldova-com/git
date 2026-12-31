/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { EventsEnd } from "../enums/events-end.ts";
import type { CommitChecks } from "./commit-checks.ts";
import type { FoundEvent } from "./found-event.ts";

export class FoundEvents {
  public readonly events: readonly FoundEvent[];
  public readonly end: EventsEnd;
  public readonly newestAt: number;
  public readonly page: number;
  public readonly readTo: number;
  // What the checks of every commit read say, also of those without news.
  public readonly commits: readonly CommitChecks[];

  public constructor(events: readonly FoundEvent[], end: EventsEnd, newestAt: number = 0, page: number = 1, readTo: number = 0,
    commits: readonly CommitChecks[] = []) {
    this.events = events;
    this.end = end;
    this.newestAt = newestAt;
    this.page = page;
    this.readTo = readTo;
    this.commits = commits;
  }

  public static newestOf(parts: readonly FoundEvents[]): FoundEvents {
    const newestAt: number = Math.max(...parts.map(t => t.newestAt));
    return FoundEvents.joined(parts.filter(t => t.end === EventsEnd.Missing || t.newestAt === newestAt));
  }

  public static joined(parts: readonly FoundEvents[]): FoundEvents {
    const end: EventsEnd = [EventsEnd.Missing, EventsEnd.TooMany].find(t => parts.some(u => u.end === t)) ?? EventsEnd.Reached;
    return new FoundEvents(parts.flatMap(t => t.events), end, Math.max(...parts.map(t => t.newestAt)));
  }
}
