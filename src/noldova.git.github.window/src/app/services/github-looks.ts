/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CheckState, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";

import { GitHubLook } from "../models/github-look.ts";
import { GitHubLookColor } from "../models/github-look-color.ts";
import { Resources } from "../../resources.ts";

export class GitHubLooks {
  public static readonly mark: string = GitHubLooks.imageOf(Resources.markOcticon);

  private static readonly open: GitHubLookColor = GitHubLooks.colorOf(Resources.openColor, Resources.fillPercent);
  private static readonly muted: GitHubLookColor = GitHubLooks.colorOf(Resources.mutedColor, Resources.fillPercent);
  private static readonly closed: GitHubLookColor = GitHubLooks.colorOf(Resources.closedColor, Resources.closedFillPercent);
  private static readonly running: GitHubLookColor = GitHubLooks.colorOf(Resources.runningColor, Resources.fillPercent);
  private static readonly doneLight: GitHubLookColor = GitHubLooks.colorOf(Resources.doneLightColor, Resources.doneLightFillPercent);
  private static readonly doneDark: GitHubLookColor = GitHubLooks.colorOf(Resources.doneDarkColor, Resources.doneDarkFillPercent);
  private static readonly looks: ReadonlyMap<string, GitHubLook> = GitHubLooks.lookMap();
  private static readonly runs: Readonly<Record<CheckState, GitHubLook>> = {
    [CheckState.Queued]: GitHubLooks.runOf(CheckState.Queued, Resources.checkQueuedOcticon, GitHubLooks.muted),
    [CheckState.Running]: GitHubLooks.runOf(CheckState.Running, Resources.checkRunningOcticon, GitHubLooks.running),
    [CheckState.Succeeded]: GitHubLooks.runOf(CheckState.Succeeded, Resources.checkSucceededOcticon, GitHubLooks.open),
    [CheckState.Failed]: GitHubLooks.runOf(CheckState.Failed, Resources.checkFailedOcticon, GitHubLooks.closed),
    [CheckState.Neutral]: GitHubLooks.runOf(CheckState.Neutral, Resources.notPlannedOcticon, GitHubLooks.muted)
  };

  public static readonly commit: GitHubLook = new GitHubLook(Resources.commitLabel, Resources.commitLabel, GitHubLooks.imageOf(Resources.commitOcticon),
    GitHubLooks.muted, GitHubLooks.muted);
  public static readonly branch: GitHubLook = new GitHubLook(Resources.branchLabel, Resources.branchLabel, GitHubLooks.imageOf(Resources.branchOcticon),
    GitHubLooks.muted, GitHubLooks.muted);

  public static of(kind: ReferenceKind, state: ReferenceState): GitHubLook | null {
    return GitHubLooks.looks.get(GitHubLooks.keyOf(kind, state)) ?? null;
  }

  public static ofRun(state: CheckState): GitHubLook {
    return GitHubLooks.runs[state];
  }


  private static lookMap(): ReadonlyMap<string, GitHubLook> {
    const looks: Map<string, GitHubLook> = new Map();
    GitHubLooks.add(looks, ReferenceKind.PullRequest, ReferenceState.Open, Resources.openLabel, Resources.pullRequestOcticon, GitHubLooks.open);
    GitHubLooks.add(looks, ReferenceKind.PullRequest, ReferenceState.Draft, Resources.draftLabel, Resources.pullRequestDraftOcticon, GitHubLooks.muted);
    GitHubLooks.add(looks, ReferenceKind.PullRequest, ReferenceState.Merged, Resources.mergedLabel, Resources.mergedOcticon, GitHubLooks.doneLight, GitHubLooks.doneDark);
    GitHubLooks.add(looks, ReferenceKind.PullRequest, ReferenceState.Closed, Resources.closedLabel, Resources.pullRequestClosedOcticon, GitHubLooks.closed);
    GitHubLooks.add(looks, ReferenceKind.Issue, ReferenceState.Open, Resources.openLabel, Resources.issueOpenedOcticon, GitHubLooks.open);
    GitHubLooks.add(looks, ReferenceKind.Issue, ReferenceState.ClosedDone, Resources.closedLabel, Resources.issueClosedOcticon, GitHubLooks.doneLight, GitHubLooks.doneDark);
    GitHubLooks.add(looks, ReferenceKind.Issue, ReferenceState.ClosedNotPlanned, Resources.closedLabel, Resources.notPlannedOcticon, GitHubLooks.muted);
    return looks;
  }

  private static add(looks: Map<string, GitHubLook>, kind: ReferenceKind, state: ReferenceState, stateLabel: string, icon: string, light: GitHubLookColor,
    dark: GitHubLookColor = light): void {
    looks.set(GitHubLooks.keyOf(kind, state), new GitHubLook(Resources.kindLabels[kind], stateLabel, GitHubLooks.imageOf(icon), light, dark));
  }

  private static runOf(state: CheckState, icon: string, color: GitHubLookColor): GitHubLook {
    return new GitHubLook(Resources.runLabel, Resources.checkLabels[state], GitHubLooks.imageOf(icon), color, color);
  }

  private static keyOf(kind: ReferenceKind, state: ReferenceState): string {
    return Resources.formatLookKey(kind, state);
  }

  private static colorOf(color: string, percent: number): GitHubLookColor {
    return new GitHubLookColor(color, Resources.formatFill(color, percent));
  }

  private static imageOf(svg: string): string {
    return Resources.svgImagePrefix + encodeURIComponent(svg);
  }
}
