/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { RunActionOutcome } from "../enums/run-action-outcome.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class RunActionAnswer {
  private static readonly FIELDS: readonly string[] = [Resources.outcomeField, Resources.reasonField];
  private static readonly OUTCOMES: readonly RunActionOutcome[] = Object.values(RunActionOutcome);

  public readonly outcome: RunActionOutcome;
  public readonly reason: string | null;

  public constructor(outcome: RunActionOutcome, reason: string | null = null, reader?: JsonReader) {
    if (!Object.isNull(reason)) {
      if (outcome !== RunActionOutcome.Refused)
        FieldCheck.fail(Resources.reasonField, Resources.refusalReasonExpected, reader);
      FieldCheck.requireText(reason, Resources.reasonField, reader);
    }

    this.outcome = outcome;
    this.reason = reason;
  }

  public static fromJson(value: unknown, path?: string): RunActionAnswer {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, RunActionAnswer.FIELDS);
    return new RunActionAnswer(reader.readOneOf(Resources.outcomeField, RunActionAnswer.OUTCOMES), reader.readNullableString(Resources.reasonField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.outcomeField]: this.outcome, [Resources.reasonField]: this.reason };
  }
}
