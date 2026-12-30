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

export class LineCounts {
  private static readonly FIELDS: readonly string[] = [Resources.addedField, Resources.removedField, Resources.lineEndsField, Resources.byteOrderMarkField];

  public readonly added: number;
  public readonly removed: number;
  public readonly lineEnds: boolean;
  public readonly byteOrderMark: boolean;

  public constructor(added: number, removed: number, reader?: JsonReader, lineEnds: boolean = false, byteOrderMark: boolean = false) {
    FieldCheck.requireCount(added, Resources.addedField, reader);
    FieldCheck.requireCount(removed, Resources.removedField, reader);

    this.added = added;
    this.removed = removed;
    this.lineEnds = lineEnds;
    this.byteOrderMark = byteOrderMark;
  }

  public static fromJson(value: unknown, path?: string): LineCounts {
    return LineCounts.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): LineCounts {
    FieldCheck.refuseUnknownFields(reader, LineCounts.FIELDS);
    return new LineCounts(reader.readInteger(Resources.addedField), reader.readInteger(Resources.removedField), reader,
      reader.hasField(Resources.lineEndsField) && reader.readBoolean(Resources.lineEndsField),
      reader.hasField(Resources.byteOrderMarkField) && reader.readBoolean(Resources.byteOrderMarkField));
  }

  public toJson(): JsonObject {
    return {
      [Resources.addedField]: this.added,
      [Resources.removedField]: this.removed,
      ...this.lineEnds ? { [Resources.lineEndsField]: true } : {},
      ...this.byteOrderMark ? { [Resources.byteOrderMarkField]: true } : {}
    };
  }
}
