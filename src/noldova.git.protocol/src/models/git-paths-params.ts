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

export class GitPathsParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.pathsField, Resources.basedOnField, Resources.allField, Resources.progressField,
    Resources.pathBytesField];

  public readonly folder: string;
  public readonly paths: readonly string[];
  public readonly basedOn: string;
  public readonly all: boolean;
  public readonly progress: string | null;
  public readonly pathBytes: readonly string[] | null;

  public constructor(folder: string, paths: readonly string[], basedOn: string, all: boolean = false, progress: string | null = null, reader?: JsonReader,
    pathBytes: readonly string[] | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    if (all ? paths.length > 0 : paths.length === 0 || paths.length > Resources.maximumWritePathCount)
      FieldCheck.fail(Resources.pathsField, Resources.pathCountExpected, reader);
    paths.forEach((path, index) => FieldCheck.requireRelativePath(path, Resources.pathsField, reader, index));
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);
    if (!Object.isNull(progress)) {
      FieldCheck.requireText(progress, Resources.progressField, reader);
      FieldCheck.requireLine(progress, Resources.progressField, reader);
    }
    if (!Object.isNull(pathBytes)) {
      if (pathBytes.length !== paths.length)
        FieldCheck.fail(Resources.pathBytesField, Resources.pathBytesCountExpected, reader);
      pathBytes.forEach((bytes, index) => FieldCheck.requirePathBytes(bytes === "" ? undefined : bytes, Resources.pathBytesField, reader, index));
    }

    this.folder = folder;
    this.paths = paths;
    this.basedOn = basedOn;
    this.all = all;
    this.progress = progress;
    this.pathBytes = pathBytes;
  }

  public static fromJson(value: unknown, path?: string): GitPathsParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitPathsParams.FIELDS);
    return new GitPathsParams(
      reader.readString(Resources.folderField),
      reader.readStringArray(Resources.pathsField),
      reader.readString(Resources.basedOnField),
      reader.hasField(Resources.allField) && reader.readBoolean(Resources.allField),
      reader.hasField(Resources.progressField) ? reader.readString(Resources.progressField) : null,
      reader,
      reader.hasField(Resources.pathBytesField) ? reader.readStringArray(Resources.pathBytesField) : null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.pathsField]: [...this.paths],
      [Resources.basedOnField]: this.basedOn,
      ...this.all ? { [Resources.allField]: true } : {},
      ...Object.isNull(this.progress) ? {} : { [Resources.progressField]: this.progress },
      ...Object.isNull(this.pathBytes) ? {} : { [Resources.pathBytesField]: [...this.pathBytes] }
    };
  }
}
