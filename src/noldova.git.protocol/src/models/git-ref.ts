/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type JsonObject, JsonReader } from "@noldova/context.json";

import { RefKind } from "../enums/ref-kind.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class GitRef {
  private static readonly FIELDS: readonly string[] = [Resources.kindField, Resources.nameField];

  public readonly kind: RefKind;
  public readonly name: string;

  public constructor(kind: RefKind, name: string, reader?: JsonReader) {
    FieldCheck.requireLine(name, Resources.nameField, reader);
    if (kind !== RefKind.Head && name.length === 0)
      FieldCheck.fail(Resources.nameField, Resources.refNameExpected, reader);

    this.kind = kind;
    this.name = name;
  }

  public static fromJson(value: unknown, path?: string): GitRef {
    return GitRef.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitRef {
    FieldCheck.refuseUnknownFields(reader, GitRef.FIELDS);
    return new GitRef(reader.readOneOf(Resources.kindField, Object.values(RefKind)), reader.readString(Resources.nameField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.kindField]: this.kind, [Resources.nameField]: this.name };
  }
}
