/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { MergeMethod, MergeRule, MergeRuleKind, PullRequestActions, PullRequestBlock } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";
import type { RepositoryAnswer } from "./repository-answer.ts";
import { RequiredCheck } from "./required-check.ts";

export class PullRequestStanding {
  private static readonly METHODS: ReadonlyMap<MergeMethod, string> = new Map([[MergeMethod.Merge, Resources.graphMergeAllowedField],
    [MergeMethod.Squash, Resources.graphSquashAllowedField], [MergeMethod.Rebase, Resources.graphRebaseAllowedField]]);

  private readonly pages: readonly JsonReader[];
  private readonly isWhole: boolean;
  private readonly account: JsonReader;
  private readonly repository: JsonReader;
  private readonly pull: JsonReader;
  private readonly rules: readonly JsonReader[];

  public constructor(answer: RepositoryAnswer, before: PullRequestStanding | null = null) {
    this.account = answer.data.readObject(Resources.graphViewerField);
    this.repository = answer.repository;
    this.pull = this.repository.readObject(Resources.graphPullRequestField);
    this.pages = [...before?.pages ?? [], this.pull];
    const rules: JsonReader | null = this.pull.readNullableObject(Resources.graphBaseField)?.readNullableObject(Resources.graphRulesField) ?? null;
    this.rules = rules?.readObjectArray(Resources.graphNodesField) ?? [];
    this.isWhole = answer.isWhole && (before?.isWhole ?? true) && !Object.isNull(rules)
      && !rules.readObject(Resources.graphPageField).readBoolean(Resources.graphHasNextField);
  }

  public get commitId(): string {
    return this.pull.readString(Resources.graphHeadCommitField);
  }

  public get baseBranch(): string {
    return this.pull.readString(Resources.graphBaseNameField);
  }

  public get checksCursor(): string | null {
    const rollup: JsonReader | null = this.pull.readNullableObject(Resources.graphRollupField);
    return Object.isNull(rollup) ? null : PullRequestStanding.cursorOf(rollup.readObject(Resources.graphContextsField));
  }

  public get threadsCursor(): string | null {
    return PullRequestStanding.cursorOf(this.pull.readObject(Resources.graphThreadsField));
  }

  public get mayHideBehind(): boolean {
    return this.isBlocked && (this.parametersOf(Resources.graphChecksRule).some(t => t.readBoolean(Resources.graphStrictField))
      || (this.classicRule(Resources.graphProtectionField)?.readBoolean(Resources.graphClassicStrictField) ?? false));
  }

  // GitHub's own word, viewerCanMergeAsAdmin, stays false for an administrator it lets merge, so the rules themselves say who may skip them.
  public get rulesetsToAsk(): readonly number[] {
    if (!this.isBlocked || this.canMergeAsAdmin)
      return [];
    const ids: readonly (number | null)[] = this.rules
      .map(t => t.readNullableObject(Resources.graphRulesetField)?.readNullableInteger(Resources.graphDatabaseIdField) ?? null);
    return [...new Set(ids.filter(t => !Object.isNull(t)))];
  }

  public actionsOf(isBehind: boolean | null, canBypass: boolean): PullRequestActions {
    const mergeBlock: PullRequestBlock | null = this.mergeBlock;
    return new PullRequestActions(this.commitId, this.baseBranch, this.reviewBlock, mergeBlock, Object.isNull(mergeBlock) ? this.methods : [],
      Object.isNull(mergeBlock) ? this.unmetRules(isBehind) : [], this.canMergeAsAdmin || canBypass,
      this.isOpen && this.pull.readBoolean(Resources.graphCanCloseField),
      this.ownReviewId, undefined, String(this.account.readInteger(Resources.graphDatabaseIdField)), this.account.readString(Resources.loginField));
  }

  private get ownReviewId(): string | null {
    return this.pull.readNullableObject(Resources.graphOpinionsField)?.readObjectArray(Resources.graphNodesField)
      .find(t => t.readBoolean(Resources.graphOwnField))?.readString(Resources.idField) ?? null;
  }

  private get isOpen(): boolean {
    return this.pull.readString(Resources.stateField) === Resources.graphOpenState;
  }

  private get canWrite(): boolean {
    return !this.repository.readBoolean(Resources.graphArchivedField)
      && Resources.graphWritePermissions.includes(this.repository.readNullableString(Resources.graphPermissionField) ?? "");
  }

  private get canMergeAsAdmin(): boolean {
    return this.pull.readBoolean(Resources.graphAdminMergeField)
      || this.repository.readNullableString(Resources.graphPermissionField) === Resources.graphAdminPermission
      && this.classicRule(Resources.graphProtectionField)?.readBoolean(Resources.graphClassicAdminField) === false;
  }

  private get status(): string {
    return this.pull.readString(Resources.graphMergeStateField);
  }

  private get isBlocked(): boolean {
    return !Resources.graphMergeableStates.includes(this.status) && Object.isNull(this.mergeBlock);
  }

  private get reviewBlock(): PullRequestBlock | null {
    if (!this.isOpen)
      return PullRequestBlock.NotOpen;
    if (!this.canWrite)
      return PullRequestBlock.NoRight;
    return this.pull.readBoolean(Resources.graphOwnField) ? PullRequestBlock.Own : null;
  }

  private get mergeBlock(): PullRequestBlock | null {
    const mergeable: string = this.pull.readString(Resources.graphMergeableField);
    if (!this.isOpen)
      return PullRequestBlock.NotOpen;
    if (!this.canWrite || this.methods.length === 0)
      return PullRequestBlock.NoRight;
    if (this.pull.readBoolean(Resources.graphDraftField))
      return PullRequestBlock.Draft;
    if (this.pull.readBoolean(Resources.graphQueueField))
      return PullRequestBlock.Queue;
    if (mergeable === Resources.graphConflictingState || this.status === Resources.graphDirtyState)
      return PullRequestBlock.Conflict;
    const isSteady: boolean = this.pages.every(t => t.readString(Resources.graphHeadCommitField) === this.commitId
      && t.readString(Resources.graphBaseNameField) === this.baseBranch);
    return !isSteady || mergeable === Resources.graphUnknownState || this.status === Resources.graphUnknownState ? PullRequestBlock.NotKnown : null;
  }

  private get methods(): readonly MergeMethod[] {
    const usual: string = this.repository.readString(Resources.graphUsualMethodField);
    const allowed: readonly MergeMethod[] = [...PullRequestStanding.METHODS].filter(([, field]) => this.repository.readBoolean(field)).map(([method]) => method);
    const isLinear: boolean = this.rules.some(t => t.readString(Resources.typeField) === Resources.graphLinearRule)
      || (this.classicRule(Resources.graphUpdateRuleField)?.readBoolean(Resources.graphClassicLinearField) ?? false);
    const byRules: readonly (readonly string[])[] = this.parametersOf(Resources.graphPullRequestRule)
      .filter(t => !Object.isNull(t.readValue(Resources.graphRuleMethodsField))).map(t => t.readStringArray(Resources.graphRuleMethodsField));
    return allowed.filter(t => !(isLinear && t === MergeMethod.Merge) && byRules.every(own => own.includes(t.toUpperCase())))
      .toSorted((a, b) => Number(b.toUpperCase() === usual) - Number(a.toUpperCase() === usual));
  }

  private unmetRules(isBehind: boolean | null): readonly MergeRule[] {
    if (!this.isBlocked)
      return [];
    const decision: string | null = this.pull.readNullableString(Resources.graphDecisionField);
    const found: readonly MergeRule[] = [
      ...this.unmetChecks(),
      ...decision === Resources.graphReviewRequired ? [new MergeRule(MergeRuleKind.MissingReview)] : [],
      ...decision === Resources.graphChangesRequested ? [new MergeRule(MergeRuleKind.ChangesRequested)] : [],
      ...this.needsThreads && this.hasOpenThread ? [new MergeRule(MergeRuleKind.OpenThreads)] : [],
      ...isBehind === true || this.status === Resources.graphBehindState ? [new MergeRule(MergeRuleKind.Behind)] : [],
      ...[...this.uncheckedRules].map(t => new MergeRule(MergeRuleKind.Other, t))
    ];
    return found.length === 0 || !this.isWhole || Object.isNull(isBehind) ? [...found, new MergeRule(MergeRuleKind.Other)] : found;
  }

  private unmetChecks(): readonly MergeRule[] {
    const names: ReadonlySet<string> = new Set([
      ...this.parametersOf(Resources.graphChecksRule).flatMap(t => t.readObjectArray(Resources.graphRuleChecksField).map(check => check.readString(Resources.graphContextField))),
      ...this.classicChecks
    ]);
    const latest: Map<string, RequiredCheck> = new Map();
    for (const check of this.pages.flatMap(t => t.readNullableObject(Resources.graphRollupField)?.readObject(Resources.graphContextsField)
      .readObjectArray(Resources.graphNodesField) ?? []).map(t => RequiredCheck.of(t))) {
      const known: RequiredCheck | undefined = latest.get(check.name);
      if ((check.isRequired || names.has(check.name)) && (Object.isUndefined(known) || check.startedAt >= known.startedAt))
        latest.set(check.name, check);
    }
    const missing: readonly string[] = [...names].filter(t => !latest.has(t));
    const reported: readonly MergeRule[] = [...latest.values()].flatMap(t => Object.isNull(t.unmet) ? [] : [new MergeRule(t.unmet, t.name)]);
    return [...reported, ...missing.map(t => new MergeRule(MergeRuleKind.MissingCheck, t))];
  }

  private get classicChecks(): readonly string[] {
    const rule: JsonReader | null = this.classicRule(Resources.graphUpdateRuleField);
    return Object.isNull(rule) || Object.isNull(rule.readValue(Resources.graphClassicChecksField)) ? [] : rule.readStringArray(Resources.graphClassicChecksField);
  }

  private get needsThreads(): boolean {
    return this.rules.some(t => t.readString(Resources.typeField) === Resources.graphThreadsRule)
      || this.parametersOf(Resources.graphPullRequestRule).some(t => t.readBoolean(Resources.graphRuleThreadsField))
      || (this.classicRule(Resources.graphUpdateRuleField)?.readBoolean(Resources.graphClassicThreadsField) ?? false);
  }

  private get hasOpenThread(): boolean {
    return this.pages.some(t => t.readObject(Resources.graphThreadsField).readObjectArray(Resources.graphNodesField)
      .some(thread => !thread.readBoolean(Resources.graphResolvedField)));
  }

  private get uncheckedRules(): ReadonlySet<string> {
    const reviews: readonly JsonReader[] = this.parametersOf(Resources.graphPullRequestRule);
    const classic: JsonReader | null = this.classicRule(Resources.graphUpdateRuleField);
    return new Set([
      ...this.rules.map(t => t.readString(Resources.typeField)).filter(t => !Resources.graphKnownRules.includes(t)).map(t => Resources.formatRuleName(t)),
      ...reviews.some(t => t.readBoolean(Resources.graphLastPushField)) ? [Resources.lastPushRuleName] : [],
      ...reviews.some(t => t.hasField(Resources.graphExtraApprovalField) && t.readBoolean(Resources.graphExtraApprovalField)) ? [Resources.extraApprovalRuleName] : [],
      ...reviews.some(t => PullRequestStanding.namesReviewers(t)) ? [Resources.requiredReviewersRuleName] : [],
      ...classic?.readBoolean(Resources.graphClassicSignaturesField) === true ? [Resources.signaturesRuleName] : [],
      ...classic?.readBoolean(Resources.graphClassicPushField) === false ? [Resources.pushRuleName] : []
    ]);
  }

  private parametersOf(type: string): readonly JsonReader[] {
    return this.rules.filter(t => t.readString(Resources.typeField) === type).map(t => t.readObject(Resources.graphParametersField));
  }

  private classicRule(field: string): JsonReader | null {
    return this.pull.readNullableObject(Resources.graphBaseField)?.readNullableObject(field) ?? null;
  }

  private static namesReviewers(rule: JsonReader): boolean {
    return rule.hasField(Resources.graphRequiredReviewersField) && !Object.isNull(rule.readValue(Resources.graphRequiredReviewersField))
      && rule.readObjectArray(Resources.graphRequiredReviewersField).length > 0;
  }

  private static cursorOf(connection: JsonReader): string | null {
    const page: JsonReader = connection.readObject(Resources.graphPageField);
    return page.readBoolean(Resources.graphHasNextField) ? page.readString(Resources.graphCursorField) : null;
  }
}
