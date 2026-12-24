/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { CheckState } from "../enums/check-state.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { HostRunStep } from "./host-run-step.ts";

export class HostRunJob {
  private static readonly FIELDS: readonly string[] = [Resources.idField, Resources.nameField, Resources.stateField, Resources.isCancelledField,
    Resources.urlField, Resources.startedAtField, Resources.finishedAtField, Resources.stepsField];
  private static readonly STATES: readonly CheckState[] = Object.values(CheckState);

  public readonly id: string;
  public readonly name: string;
  public readonly state: CheckState;
  public readonly isCancelled: boolean;
  public readonly url: string | null;
  public readonly startedAt: number | null;
  public readonly finishedAt: number | null;
  public readonly steps: readonly HostRunStep[];

  public constructor(id: string, name: string, state: CheckState, isCancelled: boolean, url: string | null, startedAt: number | null,
    finishedAt: number | null, steps: readonly HostRunStep[], reader?: JsonReader) {
    FieldCheck.requireJobId(id, Resources.idField, reader);
    FieldCheck.requireText(name, Resources.nameField, reader);
    FieldCheck.requireCancelled(isCancelled, state, reader);
    if (!Object.isNull(url))
      FieldCheck.requireHttps(url, Resources.urlField, reader);
    FieldCheck.requireTimes(state, startedAt, finishedAt, reader);

    this.id = id;
    this.name = name;
    this.state = state;
    this.isCancelled = isCancelled;
    this.url = url;
    this.startedAt = startedAt;
    this.finishedAt = finishedAt;
    this.steps = [...steps];
  }

  public static fromJson(value: unknown, path?: string): HostRunJob {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRunJob.FIELDS);
    return new HostRunJob(
      reader.readString(Resources.idField),
      reader.readString(Resources.nameField),
      reader.readOneOf(Resources.stateField, HostRunJob.STATES),
      reader.readBoolean(Resources.isCancelledField),
      reader.readNullableString(Resources.urlField),
      reader.readNullableInteger(Resources.startedAtField),
      reader.readNullableInteger(Resources.finishedAtField),
      reader.readObjectArray(Resources.stepsField).map(t => HostRunStep.fromJson(t.toJson(), t.path)),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.idField]: this.id,
      [Resources.nameField]: this.name,
      [Resources.stateField]: this.state,
      [Resources.isCancelledField]: this.isCancelled,
      [Resources.urlField]: this.url,
      [Resources.startedAtField]: this.startedAt,
      [Resources.finishedAtField]: this.finishedAt,
      [Resources.stepsField]: this.steps.map(t => t.toJson())
    };
  }
}
