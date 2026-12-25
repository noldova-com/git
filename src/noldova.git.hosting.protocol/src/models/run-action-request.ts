/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { ReferenceKind } from "../enums/reference-kind.ts";
import { RunAction } from "../enums/run-action.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { HostActivityReference } from "./host-activity-reference.ts";

export class RunActionRequest {
  private static readonly FIELDS: readonly string[] = [Resources.runField, Resources.attemptField, Resources.actionField, Resources.jobField];
  private static readonly ACTIONS: readonly RunAction[] = Object.values(RunAction);

  public readonly run: HostActivityReference;
  public readonly attempt: number;
  public readonly action: RunAction;
  public readonly job: string | null;

  public constructor(run: HostActivityReference, attempt: number, action: RunAction, job: string | null = null, reader?: JsonReader) {
    if (run.kind !== ReferenceKind.Run)
      FieldCheck.fail(Resources.runField, Resources.runReferenceExpected, reader);
    FieldCheck.requirePositive(attempt, Resources.attemptField, reader);
    if ((action === RunAction.RerunJob) === Object.isNull(job))
      FieldCheck.fail(Resources.jobField, Resources.actionJobExpected, reader);
    if (!Object.isNull(job))
      FieldCheck.requireJobId(job, Resources.jobField, reader);

    this.run = run;
    this.attempt = attempt;
    this.action = action;
    this.job = job;
  }

  public static fromJson(value: unknown, path?: string): RunActionRequest {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, RunActionRequest.FIELDS);
    const run = reader.readObject(Resources.runField);
    return new RunActionRequest(HostActivityReference.fromJson(run.toJson(), run.path), reader.readInteger(Resources.attemptField),
      reader.readOneOf(Resources.actionField, RunActionRequest.ACTIONS), reader.readNullableString(Resources.jobField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.runField]: this.run.toJson(), [Resources.attemptField]: this.attempt, [Resources.actionField]: this.action, [Resources.jobField]: this.job };
  }
}
