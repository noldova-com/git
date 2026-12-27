/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { MergeRuleKind } from "../enums/merge-rule-kind.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class MergeRule {
  private static readonly FIELDS: readonly string[] = [Resources.kindField, Resources.nameField];
  private static readonly KINDS: readonly MergeRuleKind[] = Object.values(MergeRuleKind);
  private static readonly CHECKS: readonly MergeRuleKind[] = [MergeRuleKind.FailedCheck, MergeRuleKind.RunningCheck, MergeRuleKind.MissingCheck];

  public readonly kind: MergeRuleKind;
  public readonly name: string | null;

  public constructor(kind: MergeRuleKind, name: string | null = null, reader?: JsonReader) {
    if (kind !== MergeRuleKind.Other && MergeRule.CHECKS.includes(kind) === Object.isNull(name))
      FieldCheck.fail(Resources.nameField, Resources.checkNameExpected, reader);
    if (!Object.isNull(name))
      FieldCheck.requireText(name, Resources.nameField, reader);

    this.kind = kind;
    this.name = name;
  }

  public isSame(other: MergeRule): boolean {
    return this.kind === other.kind && this.name === other.name;
  }

  public static requireEachOnce(rules: readonly MergeRule[], field: string, reader?: JsonReader): void {
    if (rules.some((t, index) => rules.findIndex(other => other.isSame(t)) !== index))
      FieldCheck.fail(field, Resources.rulesExpected, reader);
  }

  public static fromJson(value: unknown, path?: string): MergeRule {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, MergeRule.FIELDS);
    return new MergeRule(reader.readOneOf(Resources.kindField, MergeRule.KINDS), reader.readNullableString(Resources.nameField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.kindField]: this.kind, [Resources.nameField]: this.name };
  }
}
