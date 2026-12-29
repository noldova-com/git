/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RepositoryEventKind } from "@noldova/git.hosting.protocol";

export class FoundEvent {
  public readonly kind: RepositoryEventKind;
  public readonly id: string;
  public readonly number: number;
  public readonly isPullRequest: boolean;
  public readonly happenedAt: number;
  public readonly actor: string | null;
  public readonly opener: string | null;
  public readonly key: string;

  public constructor(kind: RepositoryEventKind, id: string, number: number, isPullRequest: boolean, happenedAt: number, actor: string | null, opener: string | null,
    key: string = id) {
    this.kind = kind;
    this.id = id;
    this.number = number;
    this.isPullRequest = isPullRequest;
    this.happenedAt = happenedAt;
    this.actor = actor;
    this.opener = opener;
    this.key = key;
  }
}
