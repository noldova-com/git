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

export class GitStatusParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.countedField];

  public readonly folder: string;
  public readonly counted: boolean;

  public constructor(folder: string, counted: boolean = true, reader?: JsonReader) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);

    this.folder = folder;
    this.counted = counted;
  }

  public static fromJson(value: unknown, path?: string): GitStatusParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitStatusParams.FIELDS);
    return new GitStatusParams(reader.readString(Resources.folderField), reader.hasField(Resources.countedField) ? reader.readBoolean(Resources.countedField) : true, reader);
  }

  public toJson(): JsonObject {
    return this.counted ? { [Resources.folderField]: this.folder } : { [Resources.folderField]: this.folder, [Resources.countedField]: false };
  }
}
