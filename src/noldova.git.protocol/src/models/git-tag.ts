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

export class GitTag {
  private static readonly FIELDS: readonly string[] = [Resources.nameField, Resources.idField, Resources.objectField];

  public readonly name: string;
  public readonly id: string;
  public readonly object: string | null;

  public constructor(name: string, id: string, reader?: JsonReader, object: string | null = null) {
    FieldCheck.requireText(name, Resources.nameField, reader);
    FieldCheck.requireLine(name, Resources.nameField, reader);
    FieldCheck.requireObjectId(id, Resources.idField, reader);
    if (!Object.isNull(object))
      FieldCheck.requireObjectId(object, Resources.objectField, reader);

    this.name = name;
    this.id = id;
    this.object = object;
  }

  public static fromJson(value: unknown, path?: string): GitTag {
    return GitTag.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitTag {
    FieldCheck.refuseUnknownFields(reader, GitTag.FIELDS);
    return new GitTag(reader.readString(Resources.nameField), reader.readString(Resources.idField), reader, reader.readOptionalString(Resources.objectField) ?? null);
  }

  public toJson(): JsonObject {
    return { [Resources.nameField]: this.name, [Resources.idField]: this.id, ...Object.isNull(this.object) ? {} : { [Resources.objectField]: this.object } };
  }
}
