/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { DiffScopeKind } from "../enums/diff-scope-kind.ts";
import { Resources } from "../resources.ts";
import { DiffScope } from "./diff-scope.ts";
import { FieldCheck } from "./field-check.ts";

export class GitDiffParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.scopeField, Resources.pathField, Resources.originalPathField];

  public readonly folder: string;
  public readonly scope: DiffScope;
  public readonly path: string | null;
  public readonly originalPath: string | null;

  public constructor(folder: string, scope: DiffScope, path: string | null = null, reader?: JsonReader, originalPath: string | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    if (!Object.isNull(path))
      FieldCheck.requireRelativePath(path, Resources.pathField, reader);

    if (!Object.isNull(originalPath)) {
      if (Object.isNull(path) || scope.kind !== DiffScopeKind.Staged)
        FieldCheck.fail(Resources.originalPathField, Resources.stagedRenameExpected, reader);
      FieldCheck.requireRelativePath(originalPath, Resources.originalPathField, reader);
    }
    this.originalPath = originalPath;
    this.folder = folder;
    this.scope = scope;
    this.path = path;
  }

  public static fromJson(value: unknown, path?: string): GitDiffParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitDiffParams.FIELDS);
    return new GitDiffParams(reader.readString(Resources.folderField), FieldCheck.readModel(reader, Resources.scopeField, DiffScope.fromReader),
      reader.readOptionalString(Resources.pathField) ?? null, reader, reader.readOptionalString(Resources.originalPathField) ?? null);
  }

  public toJson(): JsonObject {
    const json: JsonObject = {
      [Resources.folderField]: this.folder,
      [Resources.scopeField]: this.scope.toJson(),
      ...Object.isNull(this.originalPath) ? {} : { [Resources.originalPathField]: this.originalPath }
    };
    return Object.isNull(this.path) ? json : { ...json, [Resources.pathField]: this.path };
  }
}
