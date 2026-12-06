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

export class GitFileTexts {
  private static readonly FIELDS: readonly string[] = [Resources.pathField, Resources.originalField, Resources.modifiedField, Resources.binaryField,
    Resources.missingField];

  public readonly path: string;
  public readonly original: string;
  public readonly modified: string;
  public readonly binary: boolean;
  public readonly missing: boolean;

  public constructor(path: string, original: string, modified: string, binary: boolean, missing: boolean, reader?: JsonReader) {
    FieldCheck.requireRelativePath(path, Resources.pathField, reader);
    GitFileTexts.requireSide(original, binary, Resources.originalField, reader);
    GitFileTexts.requireSide(modified, binary, Resources.modifiedField, reader);

    this.path = path;
    this.original = original;
    this.modified = modified;
    this.binary = binary;
    this.missing = missing;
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
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.pathField]: this.path,
      [Resources.originalField]: this.original,
      [Resources.modifiedField]: this.modified,
      [Resources.binaryField]: this.binary,
      [Resources.missingField]: this.missing
    };
  }

  private static requireSide(text: string, binary: boolean, field: string, reader: JsonReader | undefined): void {
    if (binary && text.length > 0)
      FieldCheck.fail(field, Resources.binaryTextsExpected, reader);
  }
}
