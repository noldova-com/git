/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { MergeMethod } from "../enums/merge-method.ts";
import { PullRequestBlock } from "../enums/pull-request-block.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { MergeRule } from "./merge-rule.ts";

export class PullRequestActions {
  private static readonly FIELDS: readonly string[] = [
    Resources.commitIdField, Resources.baseBranchField, Resources.reviewBlockField, Resources.mergeBlockField, Resources.mergeMethodsField,
    Resources.unmetRulesField, Resources.canSkipRulesField, Resources.canCloseField, Resources.ownReviewIdField,
    Resources.accountIdField, Resources.accountLoginField];
  private static readonly BLOCKS: readonly PullRequestBlock[] = Object.values(PullRequestBlock);
  private static readonly METHODS: readonly MergeMethod[] = Object.values(MergeMethod);

  public readonly commitId: string;
  public readonly baseBranch: string;
  public readonly reviewBlock: PullRequestBlock | null;
  public readonly mergeBlock: PullRequestBlock | null;
  public readonly mergeMethods: readonly MergeMethod[];
  public readonly unmetRules: readonly MergeRule[];
  public readonly canSkipRules: boolean;
  public readonly canClose: boolean;
  public readonly ownReviewId: string | null;
  public readonly accountId: string | null;
  public readonly accountLogin: string | null;

  public constructor(commitId: string, baseBranch: string, reviewBlock: PullRequestBlock | null, mergeBlock: PullRequestBlock | null,
    mergeMethods: readonly MergeMethod[], unmetRules: readonly MergeRule[], canSkipRules: boolean, canClose: boolean, ownReviewId: string | null, reader?: JsonReader,
    accountId: string | null = null, accountLogin: string | null = null) {
    FieldCheck.requireCommit(commitId, Resources.commitIdField, reader);
    FieldCheck.requireText(baseBranch, Resources.baseBranchField, reader);
    if (new Set(mergeMethods).size !== mergeMethods.length || Object.isNull(mergeBlock) === (mergeMethods.length === 0))
      FieldCheck.fail(Resources.mergeMethodsField, Resources.mergeMethodsExpected, reader);
    if (!Object.isNull(mergeBlock) && unmetRules.length > 0)
      FieldCheck.fail(Resources.unmetRulesField, Resources.unmetRulesExpected, reader);
    MergeRule.requireEachOnce(unmetRules, Resources.unmetRulesField, reader);
    if (!Object.isNull(ownReviewId))
      FieldCheck.requireText(ownReviewId, Resources.ownReviewIdField, reader);
    if (Object.isNull(accountId) !== Object.isNull(accountLogin))
      FieldCheck.fail(Resources.accountIdField, Resources.accountNameExpected, reader);
    if (!Object.isNull(accountId))
      FieldCheck.requireText(accountId, Resources.accountIdField, reader);
    if (!Object.isNull(accountLogin))
      FieldCheck.requireText(accountLogin, Resources.accountLoginField, reader);

    this.commitId = commitId;
    this.baseBranch = baseBranch;
    this.reviewBlock = reviewBlock;
    this.mergeBlock = mergeBlock;
    this.mergeMethods = [...mergeMethods];
    this.unmetRules = [...unmetRules];
    this.canSkipRules = canSkipRules;
    this.canClose = canClose;
    this.ownReviewId = ownReviewId;
    this.accountId = accountId;
    this.accountLogin = accountLogin;
  }

  public static fromJson(value: unknown, path?: string): PullRequestActions {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, PullRequestActions.FIELDS);
    return new PullRequestActions(reader.readString(Resources.commitIdField), reader.readString(Resources.baseBranchField),
      FieldCheck.readNullableMember(reader, Resources.reviewBlockField, PullRequestActions.BLOCKS),
      FieldCheck.readNullableMember(reader, Resources.mergeBlockField, PullRequestActions.BLOCKS),
      reader.readStringArray(Resources.mergeMethodsField).map(t => FieldCheck.requireMember(t, PullRequestActions.METHODS, Resources.mergeMethodsField, reader)),
      reader.readObjectArray(Resources.unmetRulesField).map(t => MergeRule.fromJson(t.toJson(), t.path)),
      reader.readBoolean(Resources.canSkipRulesField), reader.readBoolean(Resources.canCloseField),
      reader.readNullableString(Resources.ownReviewIdField), reader,
      reader.hasField(Resources.accountIdField) ? reader.readNullableString(Resources.accountIdField) : null,
      reader.hasField(Resources.accountLoginField) ? reader.readNullableString(Resources.accountLoginField) : null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.commitIdField]: this.commitId, [Resources.baseBranchField]: this.baseBranch, [Resources.reviewBlockField]: this.reviewBlock,
      [Resources.mergeBlockField]: this.mergeBlock,
      [Resources.mergeMethodsField]: [...this.mergeMethods], [Resources.unmetRulesField]: this.unmetRules.map(t => t.toJson()),
      [Resources.canSkipRulesField]: this.canSkipRules, [Resources.canCloseField]: this.canClose,
      [Resources.ownReviewIdField]: this.ownReviewId,
      ...Object.isNull(this.accountId) ? {} : { [Resources.accountIdField]: this.accountId, [Resources.accountLoginField]: this.accountLogin }
    };
  }
}
