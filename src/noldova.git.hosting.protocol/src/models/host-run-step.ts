/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { CheckState } from "../enums/check-state.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class HostRunStep {
  private static readonly FIELDS: readonly string[] = [Resources.numberField, Resources.nameField, Resources.stateField, Resources.isCancelledField,
    Resources.startedAtField, Resources.finishedAtField];
  private static readonly STATES: readonly CheckState[] = Object.values(CheckState);

  public readonly number: number;
  public readonly name: string;
  public readonly state: CheckState;
  public readonly isCancelled: boolean;
  public readonly startedAt: number | null;
  public readonly finishedAt: number | null;

  public constructor(number: number, name: string, state: CheckState, isCancelled: boolean, startedAt: number | null, finishedAt: number | null, reader?: JsonReader) {
    FieldCheck.requirePositive(number, Resources.numberField, reader);
    FieldCheck.requireText(name, Resources.nameField, reader);
    FieldCheck.requireCancelled(isCancelled, state, reader);
    FieldCheck.requireTimes(state, startedAt, finishedAt, reader);

    this.number = number;
    this.name = name;
    this.state = state;
    this.isCancelled = isCancelled;
    this.startedAt = startedAt;
    this.finishedAt = finishedAt;
  }

  public static fromJson(value: unknown, path?: string): HostRunStep {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRunStep.FIELDS);
    return new HostRunStep(
      reader.readInteger(Resources.numberField),
      reader.readString(Resources.nameField),
      reader.readOneOf(Resources.stateField, HostRunStep.STATES),
      reader.readBoolean(Resources.isCancelledField),
      reader.readNullableInteger(Resources.startedAtField),
      reader.readNullableInteger(Resources.finishedAtField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.numberField]: this.number,
      [Resources.nameField]: this.name,
      [Resources.stateField]: this.state,
      [Resources.isCancelledField]: this.isCancelled,
      [Resources.startedAtField]: this.startedAt,
      [Resources.finishedAtField]: this.finishedAt
    };
  }
}
