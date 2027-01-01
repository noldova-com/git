/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { LineEndChange } from "../enums/line-end-change.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class GitFileTexts {
  private static readonly FIELDS: readonly string[] = [Resources.pathField, Resources.originalField, Resources.modifiedField, Resources.binaryField,
    Resources.missingField, Resources.lineEndsField, Resources.byteOrderMarkField, Resources.repositoryField, Resources.stagedMissingField];

  public readonly path: string;
  public readonly original: string;
  public readonly modified: string;
  public readonly binary: boolean;
  public readonly missing: boolean;
  public readonly lineEnds: LineEndChange | null;
  public readonly byteOrderMark: boolean | null;
  public readonly repository: string | null;
  public readonly stagedMissing: boolean;

  public constructor(path: string, original: string, modified: string, binary: boolean, missing: boolean, reader?: JsonReader,
    lineEnds: LineEndChange | null = null, byteOrderMark: boolean | null = null, repository: string | null = null,
    stagedMissing: boolean = false) {
    FieldCheck.requireRelativePath(path, Resources.pathField, reader);
    GitFileTexts.requireSide(original, binary, Resources.originalField, reader);
    GitFileTexts.requireSide(modified, binary, Resources.modifiedField, reader);
    if (!Object.isNull(repository))
      FieldCheck.requireText(repository, Resources.repositoryField, reader);

    this.path = path;
    this.original = original;
    this.modified = modified;
    this.binary = binary;
    this.missing = missing;
    this.lineEnds = lineEnds;
    this.byteOrderMark = byteOrderMark;
    this.repository = repository;
    this.stagedMissing = stagedMissing;
  }

  public static fromJson(value: unknown, path?: string): GitFileTexts {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitFileTexts.FIELDS);
    return new GitFileTexts(
      reader.readString(Resources.pathField),
      reader.readString(Resources.originalField),
      reader.readString(Resources.modifiedField),
      reader.readBoolean(Resources.binaryField),
      reader.readBoolean(Resources.missingField),
      reader,
      reader.hasField(Resources.lineEndsField) ? reader.readOneOf(Resources.lineEndsField, Object.values(LineEndChange)) : null,
      reader.hasField(Resources.byteOrderMarkField) ? reader.readBoolean(Resources.byteOrderMarkField) : null,
      reader.readOptionalString(Resources.repositoryField) ?? null,
      reader.hasField(Resources.stagedMissingField) && reader.readBoolean(Resources.stagedMissingField));
  }

  public toJson(): JsonObject {
    return {
      [Resources.pathField]: this.path,
      [Resources.originalField]: this.original,
      [Resources.modifiedField]: this.modified,
      [Resources.binaryField]: this.binary,
      [Resources.missingField]: this.missing,
      ...Object.isNull(this.lineEnds) ? {} : { [Resources.lineEndsField]: this.lineEnds },
      ...Object.isNull(this.byteOrderMark) ? {} : { [Resources.byteOrderMarkField]: this.byteOrderMark },
      ...Object.isNull(this.repository) ? {} : { [Resources.repositoryField]: this.repository },
      ...this.stagedMissing ? { [Resources.stagedMissingField]: true } : {}
    };
  }

  private static requireSide(text: string, binary: boolean, field: string, reader: JsonReader | undefined): void {
    if (binary && text.length > 0)
      FieldCheck.fail(field, Resources.binaryTextsExpected, reader);
  }
}
