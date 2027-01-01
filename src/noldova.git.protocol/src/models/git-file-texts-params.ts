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

export class GitFileTextsParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.pathField, Resources.stagedField, Resources.originalPathField,
    Resources.repositoryField];

  public readonly folder: string;
  public readonly path: string;
  public readonly staged: boolean;
  public readonly originalPath: string | null;
  public readonly repository: string | null;

  public constructor(folder: string, path: string, staged: boolean, reader?: JsonReader, originalPath: string | null = null,
    repository: string | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireRelativePath(path, Resources.pathField, reader);
    if (!Object.isNull(originalPath)) {
      if (!staged)
        FieldCheck.fail(Resources.originalPathField, Resources.stagedRenameExpected, reader);
      FieldCheck.requireRelativePath(originalPath, Resources.originalPathField, reader);
    }
    if (!Object.isNull(repository))
      FieldCheck.requireText(repository, Resources.repositoryField, reader);

    this.folder = folder;
    this.path = path;
    this.staged = staged;
    this.originalPath = originalPath;
    this.repository = repository;
  }

  public static fromJson(value: unknown, path?: string): GitFileTextsParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitFileTextsParams.FIELDS);
    return new GitFileTextsParams(reader.readString(Resources.folderField), reader.readString(Resources.pathField), reader.readBoolean(Resources.stagedField),
      reader, reader.readOptionalString(Resources.originalPathField) ?? null, reader.readOptionalString(Resources.repositoryField) ?? null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.pathField]: this.path,
      [Resources.stagedField]: this.staged,
      ...Object.isNull(this.originalPath) ? {} : { [Resources.originalPathField]: this.originalPath },
      ...Object.isNull(this.repository) ? {} : { [Resources.repositoryField]: this.repository }
    };
  }
}
