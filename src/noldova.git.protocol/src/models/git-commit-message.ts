/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class GitCommitMessage {
  private static readonly FIELDS: readonly string[] = [Resources.idField, Resources.messageField];

  public readonly id: string;
  public readonly message: string;

  public constructor(id: string, message: string, reader?: JsonReader) {
    FieldCheck.requireObjectId(id, Resources.idField, reader);
    FieldCheck.requireNoNul(message, Resources.messageField, reader);

    this.id = id;
    this.message = message;
  }

  public static fromJson(value: unknown, path?: string): GitCommitMessage {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitCommitMessage.FIELDS);
    return new GitCommitMessage(reader.readString(Resources.idField), reader.readString(Resources.messageField), reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.idField]: this.id,
      [Resources.messageField]: this.message
    };
  }
}
