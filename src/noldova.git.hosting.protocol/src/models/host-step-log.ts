/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { StepLogOutcome } from "../enums/step-log-outcome.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class HostStepLog {
  private static readonly FIELDS: readonly string[] = [Resources.outcomeField, Resources.textField, Resources.errorLinesField];
  private static readonly OUTCOMES: readonly StepLogOutcome[] = Object.values(StepLogOutcome);
  private static readonly WITH_TEXT: readonly StepLogOutcome[] = [StepLogOutcome.Read, StepLogOutcome.End];

  public readonly outcome: StepLogOutcome;
  public readonly text: string | null;
  public readonly errorLines: readonly number[];

  public constructor(outcome: StepLogOutcome, text: string | null = null, errorLines: readonly number[] = [], reader?: JsonReader) {
    if (HostStepLog.WITH_TEXT.includes(outcome) === Object.isNull(text))
      FieldCheck.fail(Resources.textField, Resources.logTextExpected, reader);
    const count: number = Object.isNull(text) ? 0 : text.split(Resources.logLineSeparator).length;
    if (errorLines.some((t, index) => !Number.isSafeInteger(t) || t <= (errorLines[index - 1] ?? 0) || t > count))
      FieldCheck.fail(Resources.errorLinesField, Resources.errorLinesExpected, reader);

    this.outcome = outcome;
    this.text = text;
    this.errorLines = [...errorLines];
  }

  public static fromJson(value: unknown, path?: string): HostStepLog {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostStepLog.FIELDS);
    return new HostStepLog(reader.readOneOf(Resources.outcomeField, HostStepLog.OUTCOMES), reader.readNullableString(Resources.textField),
      reader.readNumberArray(Resources.errorLinesField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.outcomeField]: this.outcome, [Resources.textField]: this.text, [Resources.errorLinesField]: [...this.errorLines] };
  }
}
