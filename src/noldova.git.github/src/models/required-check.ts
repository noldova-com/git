/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { MergeRuleKind } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

type UnmetCheck = typeof MergeRuleKind.FailedCheck | typeof MergeRuleKind.RunningCheck;

export class RequiredCheck {
  public readonly name: string;
  public readonly isRequired: boolean;
  public readonly startedAt: string;
  public readonly unmet: UnmetCheck | null;

  private constructor(name: string, isRequired: boolean, startedAt: string | null, unmet: UnmetCheck | null) {
    this.name = name;
    this.isRequired = isRequired;
    this.startedAt = startedAt ?? Resources.graphNotStarted;
    this.unmet = unmet;
  }

  public static of(context: JsonReader): RequiredCheck {
    const isRequired: boolean = context.readBoolean(Resources.graphRequiredField);
    if (context.readString(Resources.graphTypeField) === Resources.graphCheckRunType)
      return new RequiredCheck(context.readString(Resources.nameField), isRequired, context.readNullableString(Resources.graphStartedAtField),
        RequiredCheck.unmetOf(context.readNullableString(Resources.conclusionField)));
    return new RequiredCheck(context.readString(Resources.graphContextField), isRequired, context.readString(Resources.graphCreatedAtField),
      RequiredCheck.unmetOf(context.readString(Resources.stateField)));
  }

  private static unmetOf(result: string | null): UnmetCheck | null {
    if (Object.isNull(result) || Resources.graphWaitingResults.includes(result))
      return MergeRuleKind.RunningCheck;
    return Resources.graphMetResults.includes(result) ? null : MergeRuleKind.FailedCheck;
  }
}
