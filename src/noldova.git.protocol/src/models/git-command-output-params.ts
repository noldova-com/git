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

export class GitCommandOutputParams {
  private static readonly FIELDS: readonly string[] = [Resources.idField];

  public readonly id: string;

  public constructor(id: string, reader?: JsonReader) {
    FieldCheck.requireText(id, Resources.idField, reader);
    FieldCheck.requireLine(id, Resources.idField, reader);

    this.id = id;
  }

  public static fromJson(value: unknown, path?: string): GitCommandOutputParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitCommandOutputParams.FIELDS);
    return new GitCommandOutputParams(reader.readString(Resources.idField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.idField]: this.id };
  }
}
