/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RepositoryEventKind } from "@noldova/git.hosting.protocol";

import type { EventActor } from "./event-actor.ts";

export class FoundEvent {
  public readonly kind: RepositoryEventKind;
  public readonly id: string;
  public readonly number: number;
  public readonly isPullRequest: boolean;
  public readonly happenedAt: number;
  public readonly actor: EventActor | null;
  public readonly opener: EventActor | null;
  // The repository a pull request's branch lies in, null for an issue and while GitHub names none.
  public readonly headRepositoryId: number | null;
  public readonly key: string;
  // When it last came about anew, which a later `happenedAt` alone doesn't say, as when a commit status only succeeds once more.
  public readonly renewedAt: number;

  public constructor(kind: RepositoryEventKind, id: string, number: number, isPullRequest: boolean, happenedAt: number, actor: EventActor | null,
    opener: EventActor | null, headRepositoryId: number | null, key: string = id, renewedAt: number = happenedAt) {
    this.kind = kind;
    this.id = id;
    this.number = number;
    this.isPullRequest = isPullRequest;
    this.happenedAt = happenedAt;
    this.actor = actor;
    this.opener = opener;
    this.headRepositoryId = headRepositoryId;
    this.key = key;
    this.renewedAt = renewedAt;
  }
}
