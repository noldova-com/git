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
import { ReferenceKind } from "../enums/reference-kind.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { HostActivityReference } from "./host-activity-reference.ts";
import { HostPerson } from "./host-person.ts";

export class HostRun {
  private static readonly FIELDS: readonly string[] = [Resources.referenceField, Resources.nameField, Resources.stateField, Resources.urlField,
    Resources.authorField, Resources.branchField, Resources.commitField, Resources.startedAtField, Resources.finishedAtField, Resources.failedField,
    Resources.passedField];
  private static readonly STATES: readonly CheckState[] = Object.values(CheckState);
  private static readonly FINISHED: readonly CheckState[] = [CheckState.Succeeded, CheckState.Failed, CheckState.Neutral];

  public readonly reference: HostActivityReference;
  public readonly name: string;
  public readonly state: CheckState;
  public readonly url: string;
  public readonly author: HostPerson | null;
  public readonly branch: string | null;
  public readonly commit: string | null;
  public readonly startedAt: number;
  public readonly finishedAt: number | null;
  public readonly failed: number;
  public readonly passed: number;

  public constructor(reference: HostActivityReference, name: string, state: CheckState, url: string, author: HostPerson | null, branch: string | null,
    commit: string | null, startedAt: number, finishedAt: number | null, failed: number, passed: number, reader?: JsonReader) {
    if (reference.kind !== ReferenceKind.Run)
      FieldCheck.fail(Resources.referenceField, Resources.runReferenceExpected, reader);
    FieldCheck.requireText(name, Resources.nameField, reader);
    FieldCheck.requireHttps(url, Resources.urlField, reader);
    if (!Object.isNull(branch))
      FieldCheck.requireText(branch, Resources.branchField, reader);
    if (!Object.isNull(commit))
      FieldCheck.requireCommit(commit, Resources.commitField, reader);
    FieldCheck.requirePositive(startedAt, Resources.startedAtField, reader);
    if (HostRun.FINISHED.includes(state) === Object.isNull(finishedAt) || (!Object.isNull(finishedAt) && finishedAt < startedAt))
      FieldCheck.fail(Resources.finishedAtField, Resources.finishedAtExpected, reader);
    FieldCheck.requireCount(failed, Resources.failedField, reader);
    FieldCheck.requireCount(passed, Resources.passedField, reader);

    this.reference = reference;
    this.name = name;
    this.state = state;
    this.url = url;
    this.author = author;
    this.branch = branch;
    this.commit = commit;
    this.startedAt = startedAt;
    this.finishedAt = finishedAt;
    this.failed = failed;
    this.passed = passed;
  }

  public static fromJson(value: unknown, path?: string): HostRun {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRun.FIELDS);
    const reference = reader.readObject(Resources.referenceField);
    return new HostRun(
      HostActivityReference.fromJson(reference.toJson(), reference.path),
      reader.readString(Resources.nameField),
      reader.readOneOf(Resources.stateField, HostRun.STATES),
      reader.readString(Resources.urlField),
      FieldCheck.readNullableModel(reader, Resources.authorField, HostPerson.fromJson),
      reader.readNullableString(Resources.branchField),
      reader.readNullableString(Resources.commitField),
      reader.readInteger(Resources.startedAtField),
      reader.readNullableInteger(Resources.finishedAtField),
      reader.readInteger(Resources.failedField),
      reader.readInteger(Resources.passedField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.referenceField]: this.reference.toJson(),
      [Resources.nameField]: this.name,
      [Resources.stateField]: this.state,
      [Resources.urlField]: this.url,
      [Resources.authorField]: this.author?.toJson() ?? null,
      [Resources.branchField]: this.branch,
      [Resources.commitField]: this.commit,
      [Resources.startedAtField]: this.startedAt,
      [Resources.finishedAtField]: this.finishedAt,
      [Resources.failedField]: this.failed,
      [Resources.passedField]: this.passed
    };
  }
}
