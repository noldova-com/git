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

export class GitFileTextsParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.pathField, Resources.stagedField];

  public readonly folder: string;
  public readonly path: string;
  public readonly staged: boolean;

  public constructor(folder: string, path: string, staged: boolean, reader?: JsonReader) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireRelativePath(path, Resources.pathField, reader);

    this.folder = folder;
    this.path = path;
    this.staged = staged;
  }

  public static fromJson(value: unknown, path?: string): GitFileTextsParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitFileTextsParams.FIELDS);
    return new GitFileTextsParams(reader.readString(Resources.folderField), reader.readString(Resources.pathField), reader.readBoolean(Resources.stagedField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.pathField]: this.path,
      [Resources.stagedField]: this.staged
    };
  }
}
