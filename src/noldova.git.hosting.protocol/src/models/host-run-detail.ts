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
import { HostReference } from "./host-reference.ts";
import { HostRun } from "./host-run.ts";
import { HostRunJob } from "./host-run-job.ts";

export class HostRunDetail {
  private static readonly FIELDS: readonly string[] = [Resources.runField, Resources.titleField, Resources.numberField, Resources.attemptField,
    Resources.eventField, Resources.isCancelledField, Resources.pullRequestField, Resources.jobsField, Resources.isChangeableField];

  public readonly run: HostRun;
  public readonly title: string;
  public readonly number: number;
  public readonly attempt: number;
  public readonly event: string;
  public readonly isCancelled: boolean;
  public readonly pullRequest: HostReference | null;
  public readonly jobs: readonly HostRunJob[];
  public readonly isChangeable: boolean;

  public constructor(run: HostRun, title: string, number: number, attempt: number, event: string, isCancelled: boolean, pullRequest: HostReference | null,
    jobs: readonly HostRunJob[], isChangeable: boolean = false, reader?: JsonReader) {
    FieldCheck.requireText(title, Resources.titleField, reader);
    FieldCheck.requirePositive(number, Resources.numberField, reader);
    FieldCheck.requirePositive(attempt, Resources.attemptField, reader);
    FieldCheck.requireText(event, Resources.eventField, reader);
    FieldCheck.requireCancelled(isCancelled, run.state, reader);

    this.run = run;
    this.title = title;
    this.number = number;
    this.attempt = attempt;
    this.event = event;
    this.isCancelled = isCancelled;
    this.pullRequest = pullRequest;
    this.jobs = [...jobs];
    this.isChangeable = isChangeable;
  }

  public static fromJson(value: unknown, path?: string): HostRunDetail {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRunDetail.FIELDS);
    const run = reader.readObject(Resources.runField);
    return new HostRunDetail(
      HostRun.fromJson(run.toJson(), run.path),
      reader.readString(Resources.titleField),
      reader.readInteger(Resources.numberField),
      reader.readInteger(Resources.attemptField),
      reader.readString(Resources.eventField),
      reader.readBoolean(Resources.isCancelledField),
      FieldCheck.readNullableModel(reader, Resources.pullRequestField, HostReference.fromJson),
      reader.readObjectArray(Resources.jobsField).map(t => HostRunJob.fromJson(t.toJson(), t.path)),
      reader.readBoolean(Resources.isChangeableField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.runField]: this.run.toJson(),
      [Resources.titleField]: this.title,
      [Resources.numberField]: this.number,
      [Resources.attemptField]: this.attempt,
      [Resources.eventField]: this.event,
      [Resources.isCancelledField]: this.isCancelled,
      [Resources.pullRequestField]: this.pullRequest?.toJson() ?? null,
      [Resources.jobsField]: this.jobs.map(t => t.toJson()),
      [Resources.isChangeableField]: this.isChangeable
    };
  }
}
