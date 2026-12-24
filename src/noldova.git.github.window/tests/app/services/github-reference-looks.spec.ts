/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { CheckState, HostActivityReference, HostBranch, HostChanges, HostCommit, HostItem, HostPerson,
  HostPullRequestHead, HostReference, HostRun, ReferenceKind,
  ReferenceState } from "@noldova/git.hosting.protocol";
import type { LinkReference } from "@noldova/ui.components.angular";
import { describe, expect, it, vi } from "vitest";

import { GitHubReferenceLink } from "../../../src/app/models/github-reference-link.ts";
import { GitHubLooks } from "../../../src/app/services/github-looks.ts";
import { GitHubReferenceLooks } from "../../../src/app/services/github-reference-looks.ts";

interface IKindLook {
  readonly kind: ReferenceKind;
  readonly state: ReferenceState;
  readonly kindLabel: string;
  readonly stateLabel: string;
}

describe("GitHubReferenceLooks", () => {
  const openedAt = Date.parse("2026-11-01T09:30:00.000Z");
  const closedAt = Date.parse("2026-11-07T18:05:00.000Z");
  const avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGNoCrgPRwzEcQC6IhsRLJyGqgAAAABJRU5ErkJggg==";
  const reference = new HostReference("git-github", "octocat", "hello-world", 42);
  const changes = new HostChanges(106, 1, 7, "monalisa/fix-greeting", "main", "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d");
  const itemOf = (kind: ReferenceKind, state: ReferenceState, author: HostPerson | null = new HostPerson("monalisa", avatar, null)): HostItem =>
    new HostItem(reference, kind, state, "Fix the greeting", `https://github.com/octocat/hello-world/${kind === ReferenceKind.Issue ? "issues" : "pull"}/42`, author,
      openedAt, state === ReferenceState.Open || state === ReferenceState.Draft ? null : closedAt, 3, kind === ReferenceKind.Issue ? null : changes);
  const lookOf = (item: HostItem): LinkReference => {
    const look = GitHubLooks.of(item.kind, item.state);
    if (Object.isNull(look))
      throw new Error(`GitHub has no look for ${item.kind} ${item.state}.`);
    return GitHubReferenceLooks.of(item, look);
  };
  const shown = (chip: LinkReference): readonly unknown[] =>
    [chip.reference, chip.kind, chip.state?.label ?? null, chip.icon.url, chip.icon.isMonochrome, chip.mark?.url ?? null, chip.title, chip.location];
  const kinds: readonly IKindLook[] = [
    { kind: ReferenceKind.PullRequest, state: ReferenceState.Open, kindLabel: "Pull request", stateLabel: "Open" },
    { kind: ReferenceKind.PullRequest, state: ReferenceState.Draft, kindLabel: "Pull request", stateLabel: "Draft" },
    { kind: ReferenceKind.PullRequest, state: ReferenceState.Merged, kindLabel: "Pull request", stateLabel: "Merged" },
    { kind: ReferenceKind.PullRequest, state: ReferenceState.Closed, kindLabel: "Pull request", stateLabel: "Closed" },
    { kind: ReferenceKind.Issue, state: ReferenceState.Open, kindLabel: "Issue", stateLabel: "Open" },
    { kind: ReferenceKind.Issue, state: ReferenceState.ClosedDone, kindLabel: "Issue", stateLabel: "Closed" },
    { kind: ReferenceKind.Issue, state: ReferenceState.ClosedNotPlanned, kindLabel: "Issue", stateLabel: "Closed" }
  ];

  it("draws each kind in each state with GitHub's mark, the state's label, icon and colours in both modes, and the item's title and place", () => {
    const chips = kinds.map(({ kind, state }) => lookOf(itemOf(kind, state)));

    expect(chips.map(shown)).toEqual(kinds.map(({ kind, state, kindLabel, stateLabel }) => ["octocat/hello-world#42", kindLabel, stateLabel,
      GitHubLooks.of(kind, state)?.icon, true, GitHubLooks.mark, "Fix the greeting", "octocat/hello-world #42"]));
    expect(chips.map(t => [t.state?.light.color, t.state?.light.background, t.state?.dark.color, t.state?.dark.background])).toEqual(kinds.map(({ kind, state }) => {
      const look = GitHubLooks.of(kind, state);
      return [look?.light.color, look?.light.background, look?.dark.color, look?.dark.background];
    }));
    expect(new Set(chips.map(t => t.icon.url)).size).toBe(7);
    expect(chips.filter(t => t.state?.light.color === "#8250DF").map(t => [t.kind, t.state?.label, t.state?.dark.color]))
      .toEqual([["Pull request", "Merged", "#A371F7"], ["Issue", "Closed", "#A371F7"]]);
  });

  it("draws an item in its kind's and state's look, and gives none for one without a look", () => {
    const item = itemOf(ReferenceKind.Issue, ReferenceState.Open);

    const drawn = GitHubReferenceLooks.referenceOf(item);
    const missing = vi.spyOn(GitHubLooks, "of").mockReturnValueOnce(null);
    const plain = GitHubReferenceLooks.referenceOf(item);
    missing.mockRestore();

    expect([drawn, plain]).toEqual([lookOf(item), null]);
  });

  it("gives a pull request's card its lines and files and no comment count, and an issue's card its comments and no lines", () => {
    const pull = lookOf(itemOf(ReferenceKind.PullRequest, ReferenceState.Open));
    const issue = lookOf(itemOf(ReferenceKind.Issue, ReferenceState.Open));

    expect([pull.diff?.added, pull.diff?.removed, pull.diff?.files, pull.comments]).toEqual([106, 1, 7, null]);
    expect([issue.diff, issue.comments]).toEqual([null, 3]);
    expect([pull.time?.toISOString(), pull.author?.name, pull.author?.image]).toEqual(["2026-11-01T09:30:00.000Z", "monalisa", avatar]);
  });

  it("leaves the lines and files out of a pull request's card when the host doesn't count them", () => {
    const uncounted = new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Open, "Fix the greeting", "https://github.com/octocat/hello-world/pull/42",
      null, openedAt, null, 3, HostChanges.uncounted("monalisa/fix-greeting", "main", "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d"));
    const chip = lookOf(uncounted);

    expect([chip.diff, chip.comments]).toEqual([null, null]);
  });

  it("dates a merged or closed item by when it was merged or closed, and an open or draft one by when it was opened", () => {
    expect(kinds.map(({ kind, state }) => lookOf(itemOf(kind, state)).time?.toISOString())).toEqual(kinds.map(({ state }) =>
      state === ReferenceState.Open || state === ReferenceState.Draft ? "2026-11-01T09:30:00.000Z" : "2026-11-07T18:05:00.000Z"));
  });

  it("names an author GitHub has no picture of by their login alone, and leaves the author out when GitHub no longer knows them", () => {
    const pictureless = lookOf(itemOf(ReferenceKind.Issue, ReferenceState.Open, new HostPerson("octocat", null, null)));
    const gone = lookOf(itemOf(ReferenceKind.Issue, ReferenceState.Open, null));

    expect([pictureless.author?.name, pictureless.author?.image, gone.author]).toEqual(["octocat", null, null]);
  });

  it("gives each card part of a pull request its own GitHub page: the item, the repository, the author and the changed files, and no comments page", () => {
    const pull = lookOf(itemOf(ReferenceKind.PullRequest, ReferenceState.Merged));

    expect([pull.itemHref, pull.locationHref, pull.authorHref, pull.diffHref, pull.commentsHref]).toEqual(["https://github.com/octocat/hello-world/pull/42",
      "https://github.com/octocat/hello-world", "https://github.com/monalisa", "https://github.com/octocat/hello-world/pull/42/files", null]);
  });

  it("gives each card part of an issue its own GitHub page: the item, the repository, the author and its comments, and no changed files", () => {
    const issue = lookOf(itemOf(ReferenceKind.Issue, ReferenceState.ClosedNotPlanned));

    expect([issue.itemHref, issue.locationHref, issue.authorHref, issue.diffHref, issue.commentsHref]).toEqual(["https://github.com/octocat/hello-world/issues/42",
      "https://github.com/octocat/hello-world", "https://github.com/monalisa", null, "https://github.com/octocat/hello-world/issues/42"]);
  });

  it("takes the item's page from GitHub's answer, not from the reference, and links a [bot] author with no profile page to its app's page", () => {
    const moved = new HostItem(reference, ReferenceKind.Issue, ReferenceState.Open, "Fix the greeting", "https://github.com/octo-org/greetings/issues/9",
      new HostPerson("greeting-helper[bot]", null, null), openedAt, null, 3, null);

    const chip = lookOf(moved);

    expect([chip.itemHref, chip.commentsHref, chip.authorHref, chip.locationHref]).toEqual(["https://github.com/octo-org/greetings/issues/9",
      "https://github.com/octo-org/greetings/issues/9", "https://github.com/apps/greeting-helper", "https://github.com/octocat/hello-world"]);
  });

  it("links the author's profile page as GitHub gives it, for an app whose login has no [bot] suffix and for a person", () => {
    const app = new HostPerson("greeting-helper", avatar, "https://github.com/apps/greeting-helper");
    const person = new HostPerson("monalisa", avatar, "https://github.com/monalisa-profile");

    expect([app, person].map(t => lookOf(itemOf(ReferenceKind.PullRequest, ReferenceState.Open, t)).authorHref))
      .toEqual(["https://github.com/apps/greeting-helper", "https://github.com/monalisa-profile"]);
  });

  it("leaves the author's part without a page when GitHub no longer knows the author", () => {
    expect(lookOf(itemOf(ReferenceKind.PullRequest, ReferenceState.Open, null)).authorHref).toBeNull();
  });

  it("draws an item still being read with its reference, its kind's icon, GitHub's mark and no state, title or card parts", () => {
    const look = GitHubLooks.of(ReferenceKind.PullRequest, ReferenceState.Open);
    if (Object.isNull(look))
      throw new Error("GitHub has no look for an open pull request.");

    const pending = GitHubReferenceLooks.pendingOf(new GitHubReferenceLink(reference, ReferenceKind.PullRequest), look);

    expect([...shown(pending), pending.author, pending.time, pending.diff, pending.comments])
      .toEqual(["octocat/hello-world#42", "Pull request", null, look.icon, true, GitHubLooks.mark, null, null, null, null, null, null]);
    expect([pending.itemHref, pending.locationHref, pending.authorHref, pending.diffHref, pending.commentsHref]).toEqual([null, null, null, null, null]);
  });

  describe("on a GitHub Enterprise server", () => {
    const place = "ghe.example.com";
    const home = `https://${place}/octocat/hello-world`;
    const sha = "1a23b654c9f0d17e2b8a4f6c3d5e7f9a0b1c2d3e";
    const person = new HostPerson("monalisa", null, null);
    const app = new HostPerson("greeting-helper[bot]", null, null);
    const activityOf = (kind: ReferenceKind, id: string): HostActivityReference =>
      new HostActivityReference("git-github", "octocat", "hello-world", kind, id, undefined, place);
    const itemThere = (kind: ReferenceKind, path: string, author: HostPerson): HostItem =>
      new HostItem(new HostReference("git-github", "octocat", "hello-world", 42, undefined, place), kind, ReferenceState.Open, "Fix the greeting",
        `${home}/${path}/42`, author, openedAt, null, 3, kind === ReferenceKind.Issue ? null : changes);
    const runThere = (author: HostPerson): HostRun =>
      new HostRun(activityOf(ReferenceKind.Run, "30433642"), "CI", CheckState.Queued, `${home}/actions/runs/30433642`, author, "main", sha, openedAt, null, 0, 0);

    it("keeps every page of a pull request's, an issue's and a run's card on the server, its own page for an app included", () => {
      const cardsOf = (author: HostPerson): readonly (readonly (string | null)[])[] =>
        [itemThere(ReferenceKind.PullRequest, "pull", author), itemThere(ReferenceKind.Issue, "issues", author), runThere(author)]
          .map(t => GitHubReferenceLooks.referenceOf(t))
          .map(t => [t?.itemHref ?? null, t?.locationHref ?? null, t?.authorHref ?? null, t?.diffHref ?? null, t?.commentsHref ?? null]);
      const pagesOf = (authorPage: string): readonly (readonly (string | null)[])[] => [
        [`${home}/pull/42`, home, authorPage, `${home}/pull/42/files`, null],
        [`${home}/issues/42`, home, authorPage, null, `${home}/issues/42`],
        [`${home}/actions/runs/30433642`, home, authorPage, null, null]
      ];

      expect(cardsOf(person)).toEqual(pagesOf("https://ghe.example.com/monalisa"));
      expect(cardsOf(app)).toEqual(pagesOf("https://ghe.example.com/github-apps/greeting-helper"));
    });

    it("keeps a commit's and a branch's repository on the server", () => {
      const commit = new HostCommit(activityOf(ReferenceKind.Commit, sha), sha, "Greet by name", `${home}/commit/${sha}`, null, openedAt, 3, 2, 1);
      const branch = new HostBranch(activityOf(ReferenceKind.Branch, "main"), `${home}/tree/main`, sha, "Greet by name", null, openedAt, null);

      expect([commit, branch].map(t => GitHubReferenceLooks.referenceOf(t)).map(t => [t?.itemHref, t?.locationHref]))
        .toEqual([[`${home}/commit/${sha}`, home], [`${home}/tree/main`, home]]);
    });
  });

  describe("for a branch", () => {
    const sha = "1a23b654c9f0d17e2b8a4f6c3d5e7f9a0b1c2d3e";
    const branchOf = (author: HostPerson | null, pullRequest: HostPullRequestHead | null, title: string = "Greet by name",
      place: string | null = null): HostBranch => new HostBranch(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Branch,
      "feature/greeting", undefined, place), `https://${place ?? "github.com"}/octocat/hello-world/tree/feature/greeting`, sha, title, author, openedAt, pullRequest);
    const pullUrl = "https://github.com/octocat/hello-world/pull/42";

    it("draws a branch by its repository and name, with its latest commit, that commit's author and time, and its open pull request", () => {
      const chip = GitHubReferenceLooks.ofBranch(branchOf(new HostPerson("monalisa", avatar, "https://github.com/monalisa"),
        new HostPullRequestHead(reference, "Fix the greeting", pullUrl, "feature/greeting", "main")), GitHubLooks.branch);

      expect(shown(chip)).toEqual(["octocat/hello-world", "Branch", "Branch", GitHubLooks.branch.icon, true, GitHubLooks.mark, "feature/greeting",
        "octocat/hello-world"]);
      expect([chip.time?.toISOString(), chip.author?.name, chip.author?.image, chip.details.map(t => [t.label, t.value]), chip.action?.label, chip.action?.href])
        .toEqual(["2026-11-01T09:30:00.000Z", "monalisa", avatar, [["Latest commit", "1a23b65 Greet by name"], ["Pull request", "#42 Fix the greeting"]],
          "Open pull request #42", pullUrl]);
      expect([chip.itemHref, chip.locationHref, chip.authorHref, chip.diff, chip.comments]).toEqual([
        "https://github.com/octocat/hello-world/tree/feature/greeting", "https://github.com/octocat/hello-world", "https://github.com/monalisa", null, null]);
    });

    it("leaves out a pull request, an author and a message the branch hasn't, and links a server's branch to its repository there", () => {
      const named = GitHubReferenceLooks.referenceOf(branchOf(new HostPerson("Kim Lee", null, null), null));
      const bare = GitHubReferenceLooks.referenceOf(branchOf(null, null, "", "ghe.example.com"));

      expect([named?.author?.name, named?.authorHref, named?.details.length, named?.action]).toEqual(["Kim Lee", null, 1, null]);
      expect([bare?.author, bare?.authorHref, bare?.details.map(t => t.value), bare?.locationHref])
        .toEqual([null, null, ["1a23b65"], "https://ghe.example.com/octocat/hello-world"]);
    });
  });

  describe("for a CI run or a commit", () => {
    const sha = "1a23b654c9f0d17e2b8a4f6c3d5e7f9a0b1c2d3e";
    const runReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "30433642");
    const commitReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit, sha);
    const runUrl = "https://github.com/octocat/hello-world/actions/runs/30433642";
    const runOf = (state: CheckState, failed: number = 1, passed: number = 2186, branch: string | null = "main"): HostRun => new HostRun(runReference,
      "CI · macOS x64", state, runUrl, new HostPerson("monalisa", avatar, null), branch, sha, openedAt,
      state === CheckState.Queued || state === CheckState.Running ? null : openedAt + 1_120_400, failed, passed);
    const commitOf = (author: HostPerson | null): HostCommit => new HostCommit(commitReference, sha, "Use the production sign-in limit",
      `https://github.com/octocat/hello-world/commit/${sha}`, author, openedAt, 3, 2, 1);

    it("draws a run in its state's look with its workflow, branch and short commit, its duration and its failed and passed jobs", () => {
      const look = GitHubLooks.ofRun(CheckState.Failed);
      const chip = GitHubReferenceLooks.ofRun(runOf(CheckState.Failed), look);

      expect(shown(chip)).toEqual(["octocat/hello-world run 30433642", "CI run", "Failed", look.icon, true, GitHubLooks.mark, "CI · macOS x64",
        "octocat/hello-world · main · 1a23b65"]);
      expect([chip.state?.light.color, chip.duration, chip.time?.toISOString(), chip.author?.name, chip.author?.image])
        .toEqual(["var(--nol-status-failed)", 1120, "2026-11-01T09:48:40.400Z", "monalisa", avatar]);
      expect(chip.statuses.map(t => [t.text, t.icon?.url, t.tone?.light, t.tone?.dark])).toEqual([
        ["1 failed", GitHubLooks.ofRun(CheckState.Failed).icon, "var(--nol-status-failed)", "var(--nol-status-failed)"],
        ["2,186 passed", GitHubLooks.ofRun(CheckState.Succeeded).icon, "var(--nol-status-ok)", "var(--nol-status-ok)"]
      ]);
      expect([chip.itemHref, chip.locationHref, chip.authorHref, chip.diff, chip.comments])
        .toEqual([runUrl, "https://github.com/octocat/hello-world", "https://github.com/monalisa", null, null]);
    });

    it("leaves a running run's duration out and dates it by its start, and leaves out a job count of zero and a branch GitHub doesn't name", () => {
      const chip = GitHubReferenceLooks.ofRun(runOf(CheckState.Running, 0, 0, null), GitHubLooks.ofRun(CheckState.Running));

      expect([chip.state?.label, chip.state?.light.color, chip.duration, chip.time?.toISOString(), chip.statuses, chip.location])
        .toEqual(["Running", "var(--nol-warning)", null, "2026-11-01T09:30:00.000Z", [], "octocat/hello-world · 1a23b65"]);
    });

    it("leaves the starter and their page out of a run GitHub names no starter for", () => {
      const run = new HostRun(runReference, "CI", CheckState.Queued, runUrl, null, null, null, openedAt, null, 0, 0);
      const chip = GitHubReferenceLooks.ofRun(run, GitHubLooks.ofRun(CheckState.Queued));

      expect([chip.author, chip.authorHref, chip.location]).toEqual([null, null, "octocat/hello-world"]);
    });

    it("draws a commit in the muted commit look with its first line, author, time and changes, linking the author's profile when GitHub has one", () => {
      const chip = GitHubReferenceLooks.ofCommit(commitOf(new HostPerson("monalisa", avatar, "https://github.com/monalisa")), GitHubLooks.commit);

      expect(shown(chip)).toEqual(["octocat/hello-world@1a23b65", "Commit", "Commit", GitHubLooks.commit.icon, true, GitHubLooks.mark,
        "Use the production sign-in limit", "octocat/hello-world · 1a23b65"]);
      expect([chip.state?.light.color, chip.time?.toISOString(), chip.author?.name, chip.diff?.added, chip.diff?.removed, chip.diff?.files, chip.comments])
        .toEqual(["var(--nol-text-muted)", "2026-11-01T09:30:00.000Z", "monalisa", 3, 2, 1, null]);
      expect([chip.itemHref, chip.locationHref, chip.authorHref])
        .toEqual([`https://github.com/octocat/hello-world/commit/${sha}`, "https://github.com/octocat/hello-world", "https://github.com/monalisa"]);
    });

    it("leaves a commit's changes out when GitHub doesn't tell how many files it changes", () => {
      const commit = new HostCommit(commitReference, sha, "Move every package", `https://github.com/octocat/hello-world/commit/${sha}`, null, openedAt,
        3_000, 2_000, null);

      expect(GitHubReferenceLooks.ofCommit(commit, GitHubLooks.commit).diff).toBeNull();
    });

    it("leaves a commit author's page out when GitHub knows no account for them, and the author out when there is none", () => {
      const named = GitHubReferenceLooks.ofCommit(commitOf(new HostPerson("Kim Lee", null, null)), GitHubLooks.commit);
      const none = GitHubReferenceLooks.ofCommit(commitOf(null), GitHubLooks.commit);

      expect([named.author?.name, named.authorHref, none.author, none.authorHref]).toEqual(["Kim Lee", null, null, null]);
    });

    it("draws a run or a commit still being read with its reference, its kind's pending icon and no state", () => {
      const run = GitHubReferenceLooks.pendingOf(new GitHubReferenceLink(runReference, ReferenceKind.Run), GitHubLooks.ofRun(CheckState.Queued));
      const commit = GitHubReferenceLooks.pendingOf(new GitHubReferenceLink(commitReference, ReferenceKind.Commit), GitHubLooks.commit);

      expect([shown(run), shown(commit)]).toEqual([
        ["octocat/hello-world run 30433642", "CI run", null, GitHubLooks.ofRun(CheckState.Queued).icon, true, GitHubLooks.mark, null, null],
        ["octocat/hello-world@1a23b65", "Commit", null, GitHubLooks.commit.icon, true, GitHubLooks.mark, null, null]
      ]);
    });
  });
});
