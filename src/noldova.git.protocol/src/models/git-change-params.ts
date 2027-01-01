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

export class GitChangeParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.pathField, Resources.originalStartField, Resources.originalEndField,
    Resources.modifiedStartField, Resources.modifiedEndField, Resources.originalField, Resources.modifiedField, Resources.basedOnField, Resources.repositoryField];

  public readonly folder: string;
  public readonly path: string;
  public readonly originalStart: number;
  public readonly originalEnd: number;
  public readonly modifiedStart: number;
  public readonly modifiedEnd: number;
  public readonly original: string;
  public readonly modified: string;
  public readonly basedOn: string;
  public readonly repository: string | null;

  public constructor(folder: string, path: string, originalStart: number, originalEnd: number, modifiedStart: number, modifiedEnd: number, original: string,
    modified: string, basedOn: string, reader?: JsonReader, repository: string | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireRelativePath(path, Resources.pathField, reader);
    FieldCheck.requireCount(originalStart, Resources.originalStartField, reader);
    FieldCheck.requireCount(originalEnd, Resources.originalEndField, reader);
    FieldCheck.requireCount(modifiedStart, Resources.modifiedStartField, reader);
    FieldCheck.requireCount(modifiedEnd, Resources.modifiedEndField, reader);
    if (originalEnd < originalStart)
      FieldCheck.fail(Resources.originalEndField, Resources.rangeEndExpected, reader);
    if (modifiedEnd < modifiedStart)
      FieldCheck.fail(Resources.modifiedEndField, Resources.rangeEndExpected, reader);
    if (originalEnd === originalStart && modifiedEnd === modifiedStart)
      FieldCheck.fail(Resources.modifiedEndField, Resources.changedLineExpected, reader);
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);
    if (!Object.isNull(repository))
      FieldCheck.requireText(repository, Resources.repositoryField, reader);

    this.folder = folder;
    this.path = path;
    this.originalStart = originalStart;
    this.originalEnd = originalEnd;
    this.modifiedStart = modifiedStart;
    this.modifiedEnd = modifiedEnd;
    this.original = original;
    this.modified = modified;
    this.basedOn = basedOn;
    this.repository = repository;
  }

  public static fromJson(value: unknown, path?: string): GitChangeParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitChangeParams.FIELDS);
    return new GitChangeParams(
      reader.readString(Resources.folderField),
      reader.readString(Resources.pathField),
      reader.readInteger(Resources.originalStartField),
      reader.readInteger(Resources.originalEndField),
      reader.readInteger(Resources.modifiedStartField),
      reader.readInteger(Resources.modifiedEndField),
      reader.readString(Resources.originalField),
      reader.readString(Resources.modifiedField),
      reader.readString(Resources.basedOnField),
      reader,
      reader.readOptionalString(Resources.repositoryField) ?? null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.pathField]: this.path,
      [Resources.originalStartField]: this.originalStart,
      [Resources.originalEndField]: this.originalEnd,
      [Resources.modifiedStartField]: this.modifiedStart,
      [Resources.modifiedEndField]: this.modifiedEnd,
      [Resources.originalField]: this.original,
      [Resources.modifiedField]: this.modified,
      [Resources.basedOnField]: this.basedOn,
      ...Object.isNull(this.repository) ? {} : { [Resources.repositoryField]: this.repository }
    };
  }
}
