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

export class GitTagParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.nameField, Resources.basedOnField, Resources.commitField, Resources.objectField];

  public readonly folder: string;
  public readonly name: string;
  public readonly basedOn: string;
  public readonly commit: string | null;
  public readonly object: string | null;

  public constructor(folder: string, name: string, basedOn: string, reader?: JsonReader, commit: string | null = null, object: string | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireBranchName(name, Resources.nameField, reader);
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);
    if (!Object.isNull(commit))
      FieldCheck.requireObjectId(commit, Resources.commitField, reader);
    if (!Object.isNull(object))
      FieldCheck.requireObjectId(object, Resources.objectField, reader);

    this.folder = folder;
    this.name = name;
    this.basedOn = basedOn;
    this.commit = commit;
    this.object = object;
  }

  public static fromJson(value: unknown, path?: string): GitTagParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitTagParams.FIELDS);
    return new GitTagParams(
      reader.readString(Resources.folderField),
      reader.readString(Resources.nameField),
      reader.readString(Resources.basedOnField),
      reader,
      reader.readOptionalString(Resources.commitField) ?? null,
      reader.readOptionalString(Resources.objectField) ?? null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.nameField]: this.name,
      [Resources.basedOnField]: this.basedOn,
      ...Object.isNull(this.commit) ? {} : { [Resources.commitField]: this.commit },
      ...Object.isNull(this.object) ? {} : { [Resources.objectField]: this.object }
    };
  }
}
