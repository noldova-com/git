/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { PullRequestReadFailure } from "../enums/pull-request-read-failure.ts";
import { Resources } from "../resources.ts";
import { BranchPullRequest } from "./branch-pull-request.ts";
import { FieldCheck } from "./field-check.ts";

export class HostPullRequestBatchEntry {
  private static readonly FIELDS: readonly string[] = [Resources.answerField, Resources.failureField, Resources.rateLimitedUntilField];
  private static readonly FAILURES: readonly PullRequestReadFailure[] = Object.values(PullRequestReadFailure);

  public readonly answer: BranchPullRequest | null;
  public readonly failure: PullRequestReadFailure | null;
  public readonly rateLimitedUntil: number | null;

  public constructor(answer: BranchPullRequest | null, failure: PullRequestReadFailure | null, rateLimitedUntil: number | null = null, reader?: JsonReader) {
    if (Object.isNull(answer) === Object.isNull(failure))
      FieldCheck.fail(Resources.failureField, Resources.batchFailureExpected, reader);
    if (Object.isNull(rateLimitedUntil) === (failure === PullRequestReadFailure.RateLimited))
      FieldCheck.fail(Resources.rateLimitedUntilField, Resources.rateLimitedUntilExpected, reader);
    if (!Object.isNull(rateLimitedUntil))
      FieldCheck.requirePositive(rateLimitedUntil, Resources.rateLimitedUntilField, reader);

    this.answer = answer;
    this.failure = failure;
    this.rateLimitedUntil = rateLimitedUntil;
  }

  public static answered(answer: BranchPullRequest): HostPullRequestBatchEntry {
    return new HostPullRequestBatchEntry(answer, null);
  }

  public static failed(failure: PullRequestReadFailure, rateLimitedUntil: number | null = null): HostPullRequestBatchEntry {
    return new HostPullRequestBatchEntry(null, failure, rateLimitedUntil);
  }

  public static fromJson(value: unknown, path?: string): HostPullRequestBatchEntry {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostPullRequestBatchEntry.FIELDS);
    return new HostPullRequestBatchEntry(
      FieldCheck.readNullableModel(reader, Resources.answerField, BranchPullRequest.fromJson),
      FieldCheck.readNullableMember(reader, Resources.failureField, HostPullRequestBatchEntry.FAILURES),
      reader.readNullableInteger(Resources.rateLimitedUntilField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.answerField]: this.answer?.toJson() ?? null,
      [Resources.failureField]: this.failure,
      [Resources.rateLimitedUntilField]: this.rateLimitedUntil
    };
  }
}
