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
import { StatusEntry } from "./status-entry.ts";

export class GitStatusEntries {
  private static readonly FIELDS: readonly string[] = [Resources.entriesField, Resources.moreField];

  public readonly entries: readonly StatusEntry[];
  public readonly more: boolean;

  public constructor(entries: readonly StatusEntry[], more: boolean, reader?: JsonReader) {
    if (more && entries.length === 0)
      FieldCheck.fail(Resources.moreField, Resources.moreExpected, reader);

    this.entries = entries;
    this.more = more;
  }

  public static fromJson(value: unknown, path?: string): GitStatusEntries {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitStatusEntries.FIELDS);

    return new GitStatusEntries(FieldCheck.readModels(reader, Resources.entriesField, StatusEntry.fromReader), reader.readBoolean(Resources.moreField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.entriesField]: this.entries.map(t => t.toJson()), [Resources.moreField]: this.more };
  }
}
