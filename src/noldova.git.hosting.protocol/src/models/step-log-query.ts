/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { ReferenceKind } from "../enums/reference-kind.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { HostActivityReference } from "./host-activity-reference.ts";

export class StepLogQuery {
  private static readonly FIELDS: readonly string[] = [Resources.runField, Resources.jobField, Resources.stepField];

  public readonly run: HostActivityReference;
  public readonly job: string;
  public readonly step: number;

  public constructor(run: HostActivityReference, job: string, step: number, reader?: JsonReader) {
    if (run.kind !== ReferenceKind.Run)
      FieldCheck.fail(Resources.runField, Resources.runReferenceExpected, reader);
    FieldCheck.requireJobId(job, Resources.jobField, reader);
    FieldCheck.requirePositive(step, Resources.stepField, reader);

    this.run = run;
    this.job = job;
    this.step = step;
  }

  public static fromJson(value: unknown, path?: string): StepLogQuery {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, StepLogQuery.FIELDS);
    const run = reader.readObject(Resources.runField);
    return new StepLogQuery(HostActivityReference.fromJson(run.toJson(), run.path), reader.readString(Resources.jobField), reader.readInteger(Resources.stepField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.runField]: this.run.toJson(), [Resources.jobField]: this.job, [Resources.stepField]: this.step };
  }
}
