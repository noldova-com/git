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

export class GitSaveFileParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.pathField, Resources.textField, Resources.expectedField,
    Resources.basedOnField, Resources.repositoryField];

  public readonly folder: string;
  public readonly path: string;
  public readonly text: string;
  public readonly expected: string;
  public readonly basedOn: string;
  public readonly repository: string | null;

  public constructor(folder: string, path: string, text: string, expected: string, basedOn: string, reader?: JsonReader, repository: string | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireRelativePath(path, Resources.pathField, reader);
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);
    if (!Object.isNull(repository))
      FieldCheck.requireText(repository, Resources.repositoryField, reader);

    this.folder = folder;
    this.path = path;
    this.text = text;
    this.expected = expected;
    this.basedOn = basedOn;
    this.repository = repository;
  }

  public static fromJson(value: unknown, path?: string): GitSaveFileParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitSaveFileParams.FIELDS);
    return new GitSaveFileParams(
      reader.readString(Resources.folderField),
      reader.readString(Resources.pathField),
      reader.readString(Resources.textField),
      reader.readString(Resources.expectedField),
      reader.readString(Resources.basedOnField),
      reader,
      reader.readOptionalString(Resources.repositoryField) ?? null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.pathField]: this.path,
      [Resources.textField]: this.text,
      [Resources.expectedField]: this.expected,
      [Resources.basedOnField]: this.basedOn,
      ...Object.isNull(this.repository) ? {} : { [Resources.repositoryField]: this.repository }
    };
  }
}
