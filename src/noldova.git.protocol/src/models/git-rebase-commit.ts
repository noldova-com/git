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

export class GitRebaseCommit {
  private static readonly FIELDS: readonly string[] = [Resources.idField, Resources.messageField, Resources.fixupOfField];

  public readonly id: string;
  public readonly message: string;
  public readonly fixupOf: string | null;

  public constructor(id: string, message: string, fixupOf: string | null, reader?: JsonReader) {
    FieldCheck.requireObjectId(id, Resources.idField, reader);
    FieldCheck.requireNoNul(message, Resources.messageField, reader);
    if (!Object.isNull(fixupOf))
      FieldCheck.requireObjectId(fixupOf, Resources.fixupOfField, reader);

    this.id = id;
    this.message = message;
    this.fixupOf = fixupOf;
  }

  public get subject(): string {
    const end: number = this.message.indexOf(Resources.newline);
    return end < 0 ? this.message : this.message.slice(0, end);
  }

  public static fromJson(value: unknown, path?: string): GitRebaseCommit {
    return GitRebaseCommit.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitRebaseCommit {
    FieldCheck.refuseUnknownFields(reader, GitRebaseCommit.FIELDS);
    return new GitRebaseCommit(reader.readString(Resources.idField), reader.readString(Resources.messageField), reader.readNullableString(Resources.fixupOfField),
      reader);
  }

  public toJson(): JsonObject {
    return { [Resources.idField]: this.id, [Resources.messageField]: this.message, [Resources.fixupOfField]: this.fixupOf };
  }
}
