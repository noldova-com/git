/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class HostRepositoryEvent {
  private static readonly FIELDS: readonly string[] = [Resources.idField, Resources.numberField, Resources.isPullRequestField, Resources.happenedAtField,
    Resources.canWriteField, Resources.isOwnField, Resources.isOnOwnItemField, Resources.actorIdField, Resources.isFromForkField];

  public readonly id: string;
  public readonly number: number;
  public readonly isPullRequest: boolean;
  public readonly happenedAt: number;
  public readonly canWrite: boolean;
  public readonly isOwn: boolean;
  public readonly isOnOwnItem: boolean;
  public readonly actorId: string | null;
  public readonly isFromFork: boolean;

  public constructor(id: string, number: number, isPullRequest: boolean, happenedAt: number, canWrite: boolean, isOwn: boolean, isOnOwnItem: boolean,
    reader?: JsonReader, actorId: string | null = null, isFromFork: boolean = isPullRequest) {
    FieldCheck.requireText(id, Resources.idField, reader);
    FieldCheck.requirePositive(number, Resources.numberField, reader);
    FieldCheck.requirePositive(happenedAt, Resources.happenedAtField, reader);
    if (!Object.isNull(actorId))
      FieldCheck.requireText(actorId, Resources.actorIdField, reader);
    if (isFromFork && !isPullRequest)
      FieldCheck.fail(Resources.isFromForkField, Resources.fromForkExpected, reader);

    this.id = id;
    this.number = number;
    this.isPullRequest = isPullRequest;
    this.happenedAt = happenedAt;
    this.canWrite = canWrite;
    this.isOwn = isOwn;
    this.isOnOwnItem = isOnOwnItem;
    this.actorId = actorId;
    this.isFromFork = isFromFork;
  }

  public static fromJson(value: unknown, path?: string): HostRepositoryEvent {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRepositoryEvent.FIELDS);
    return new HostRepositoryEvent(reader.readString(Resources.idField), reader.readInteger(Resources.numberField),
      reader.readBoolean(Resources.isPullRequestField), reader.readInteger(Resources.happenedAtField), reader.readBoolean(Resources.canWriteField),
      reader.readBoolean(Resources.isOwnField), reader.readBoolean(Resources.isOnOwnItemField), reader,
      reader.readNullableString(Resources.actorIdField), reader.readBoolean(Resources.isFromForkField));
  }

  public toJson(): JsonObject {
    return {
      [Resources.idField]: this.id,
      [Resources.numberField]: this.number,
      [Resources.isPullRequestField]: this.isPullRequest,
      [Resources.happenedAtField]: this.happenedAt,
      [Resources.canWriteField]: this.canWrite,
      [Resources.isOwnField]: this.isOwn,
      [Resources.isOnOwnItemField]: this.isOnOwnItem,
      [Resources.actorIdField]: this.actorId,
      [Resources.isFromForkField]: this.isFromFork
    };
  }
}
