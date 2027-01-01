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

export class GitCommand {
  private static readonly FIELDS: readonly string[] = [Resources.idField, Resources.atField, Resources.lineField, Resources.exitCodeField, Resources.millisecondsField, Resources.hasOutputField];

  public readonly id: string;
  public readonly at: string;
  public readonly line: string;
  public readonly exitCode: number | null;
  public readonly milliseconds: number;
  public readonly hasOutput: boolean;

  public constructor(id: string, at: string, line: string, exitCode: number | null, milliseconds: number, reader?: JsonReader, hasOutput: boolean = false) {
    FieldCheck.requireText(id, Resources.idField, reader);
    FieldCheck.requireLine(id, Resources.idField, reader);
    if (!Resources.dateTimePattern.test(at) || Number.isNaN(Date.parse(at)))
      FieldCheck.fail(Resources.atField, Resources.dateTimeExpected, reader);
    FieldCheck.requireText(line, Resources.lineField, reader);
    FieldCheck.requireLine(line, Resources.lineField, reader);
    if (!Object.isNull(exitCode) && !Number.isInteger(exitCode))
      FieldCheck.fail(Resources.exitCodeField, Resources.exitCodeExpected, reader);
    FieldCheck.requireCount(milliseconds, Resources.millisecondsField, reader);

    this.id = id;
    this.at = at;
    this.line = line;
    this.exitCode = exitCode;
    this.milliseconds = milliseconds;
    this.hasOutput = hasOutput;
  }

  public static fromJson(value: unknown, path?: string): GitCommand {
    return GitCommand.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitCommand {
    FieldCheck.refuseUnknownFields(reader, GitCommand.FIELDS);
    return new GitCommand(reader.readString(Resources.idField), reader.readString(Resources.atField), reader.readString(Resources.lineField),
      reader.readNullableInteger(Resources.exitCodeField), reader.readInteger(Resources.millisecondsField), reader,
      reader.hasField(Resources.hasOutputField) && reader.readBoolean(Resources.hasOutputField));
  }

  public toJson(): JsonObject {
    return {
      [Resources.idField]: this.id,
      [Resources.atField]: this.at,
      [Resources.lineField]: this.line,
      [Resources.exitCodeField]: this.exitCode,
      [Resources.millisecondsField]: this.milliseconds,
      ...this.hasOutput ? { [Resources.hasOutputField]: true } : {}
    };
  }
}
