/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { OperationKind } from "../enums/operation-kind.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class GitOperation {
  private static readonly FIELDS: readonly string[] = [Resources.kindField, Resources.fromField, Resources.messageField, Resources.editStopField];

  public readonly kind: OperationKind;
  public readonly from: string | null;
  public readonly message: string | null;
  public readonly editStop: boolean;

  public constructor(kind: OperationKind, from: string | null, message: string | null, reader?: JsonReader, editStop: boolean = false) {
    for (const [value, field] of [[from, Resources.fromField], [message, Resources.messageField]] as const)
      if (!Object.isNull(value))
        FieldCheck.requireText(value, field, reader);

    this.kind = kind;
    this.from = from;
    this.message = message;
    this.editStop = editStop;
  }

  public get commitsUnchanged(): boolean {
    return this.kind === OperationKind.Merge;
  }

  public static fromJson(value: unknown, path?: string): GitOperation {
    return GitOperation.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitOperation {
    FieldCheck.refuseUnknownFields(reader, GitOperation.FIELDS);
    return new GitOperation(
      reader.readOneOf(Resources.kindField, Object.values(OperationKind)),
      reader.readNullableString(Resources.fromField),
      reader.readNullableString(Resources.messageField),
      reader,
      reader.hasField(Resources.editStopField) ? reader.readBoolean(Resources.editStopField) : false);
  }

  public toJson(): JsonObject {
    return {
      [Resources.kindField]: this.kind,
      [Resources.fromField]: this.from,
      [Resources.messageField]: this.message,
      ...this.editStop ? { [Resources.editStopField]: true } : {}
    };
  }
}
