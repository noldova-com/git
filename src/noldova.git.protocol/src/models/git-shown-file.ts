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

export class GitShownFile {
  private static readonly FIELDS: readonly string[] = [Resources.textField, Resources.missingField];

  public readonly text: string | null;
  public readonly missing: boolean;

  public constructor(text: string | null, missing: boolean, reader?: JsonReader) {
    if (missing && !Object.isNull(text) && text.length > 0)
      FieldCheck.fail(Resources.textField, Resources.noMissingTextExpected, reader);

    this.text = text;
    this.missing = missing;
  }

  public static fromJson(value: unknown, path?: string): GitShownFile {
    return GitShownFile.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitShownFile {
    FieldCheck.refuseUnknownFields(reader, GitShownFile.FIELDS);
    return new GitShownFile(reader.readOptionalString(Resources.textField) ?? null, reader.readBoolean(Resources.missingField), reader);
  }

  public toJson(): JsonObject {
    return {
      ...Object.isNull(this.text) ? {} : { [Resources.textField]: this.text },
      [Resources.missingField]: this.missing
    };
  }
}
