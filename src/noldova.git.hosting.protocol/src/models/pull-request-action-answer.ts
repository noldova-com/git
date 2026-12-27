/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { PullRequestActionOutcome } from "../enums/pull-request-action-outcome.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class PullRequestActionAnswer {
  private static readonly FIELDS: readonly string[] = [Resources.outcomeField, Resources.reasonField];
  private static readonly OUTCOMES: readonly PullRequestActionOutcome[] = Object.values(PullRequestActionOutcome);

  public readonly outcome: PullRequestActionOutcome;
  public readonly reason: string | null;

  public constructor(outcome: PullRequestActionOutcome, reason: string | null = null, reader?: JsonReader) {
    if (!Object.isNull(reason)) {
      if (outcome !== PullRequestActionOutcome.Refused)
        FieldCheck.fail(Resources.reasonField, Resources.refusalReasonExpected, reader);
      FieldCheck.requireText(reason, Resources.reasonField, reader);
    }

    this.outcome = outcome;
    this.reason = reason;
  }

  public static fromJson(value: unknown, path?: string): PullRequestActionAnswer {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, PullRequestActionAnswer.FIELDS);
    return new PullRequestActionAnswer(reader.readOneOf(Resources.outcomeField, PullRequestActionAnswer.OUTCOMES), reader.readNullableString(Resources.reasonField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.outcomeField]: this.outcome, [Resources.reasonField]: this.reason };
  }
}
