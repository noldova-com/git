/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { CheckState, HostBranch, type HostChanges, HostCommit, type HostItem, type HostPerson, HostRun } from "@noldova/git.hosting.protocol";
import { LinkReference, LinkReferenceAction, LinkReferenceAuthor, LinkReferenceColor, LinkReferenceDetail, LinkReferenceDiff, LinkReferenceImage, LinkReferenceState, LinkReferenceStatus,
  LinkReferenceTone } from "@noldova/ui.components.angular";

import type { GitHubLook } from "../models/github-look.ts";
import type { GitHubLookColor } from "../models/github-look-color.ts";
import type { GitHubReferenceLink } from "../models/github-reference-link.ts";
import { Resources } from "../../resources.ts";
import { GitHubLooks } from "./github-looks.ts";

export class GitHubReferenceLooks {
  private static readonly mark: LinkReferenceImage = new LinkReferenceImage(GitHubLooks.mark);
  private static readonly failedJobs: GitHubLook = GitHubLooks.ofRun(CheckState.Failed);
  private static readonly passedJobs: GitHubLook = GitHubLooks.ofRun(CheckState.Succeeded);

  public static pendingOf(link: GitHubReferenceLink, look: GitHubLook): LinkReference {
    return new LinkReference(link.reference.text, look.kindLabel, new LinkReferenceImage(look.icon), { mark: GitHubReferenceLooks.mark });
  }

  public static referenceOf(answer: HostItem | HostRun | HostCommit | HostBranch): LinkReference | null {
    if (answer instanceof HostBranch)
      return GitHubReferenceLooks.ofBranch(answer, GitHubLooks.branch);
    if (answer instanceof HostCommit)
      return GitHubReferenceLooks.ofCommit(answer, GitHubLooks.commit);
    if (answer instanceof HostRun)
      return GitHubReferenceLooks.ofRun(answer, GitHubLooks.ofRun(answer.state));
    const look = GitHubLooks.of(answer.kind, answer.state);
    return Object.isNull(look) ? null : GitHubReferenceLooks.of(answer, look);
  }

  public static of(item: HostItem, look: GitHubLook): LinkReference {
    const { reference, author, changes } = item;
    const host: string = reference.place ?? Resources.gitHubHost;
    return new LinkReference(reference.text, look.kindLabel, new LinkReferenceImage(look.icon), {
      mark: GitHubReferenceLooks.mark,
      state: GitHubReferenceLooks.stateOf(look),
      title: item.title,
      location: Resources.formatGitHubReferenceLocation(reference.owner, reference.repository, reference.number),
      author: Object.isNull(author) ? null : new LinkReferenceAuthor(author.login, author.avatar),
      time: new Date(item.closedAt ?? item.createdAt),
      diff: Object.isNull(changes) ? null : GitHubReferenceLooks.diffOf(changes),
      comments: Object.isNull(changes) ? item.comments : null,
      itemHref: item.url,
      locationHref: Resources.formatGitHubRepositoryAddress(host, reference.owner, reference.repository),
      authorHref: Object.isNull(author) ? null : GitHubReferenceLooks.addressOf(host, author),
      diffHref: Object.isNull(changes) ? null : Resources.formatGitHubPullFilesAddress(host, reference.owner, reference.repository, reference.number),
      commentsHref: Object.isNull(changes) ? item.url : null
    });
  }

  public static ofRun(run: HostRun, look: GitHubLook): LinkReference {
    const { reference, author, finishedAt } = run;
    const host: string = reference.place ?? Resources.gitHubHost;
    const statuses: readonly LinkReferenceStatus[] = [
      ...run.failed > 0 ? [GitHubReferenceLooks.statusOf(Resources.formatFailedJobs(run.failed), GitHubReferenceLooks.failedJobs)] : [],
      ...run.passed > 0 ? [GitHubReferenceLooks.statusOf(Resources.formatPassedJobs(run.passed), GitHubReferenceLooks.passedJobs)] : []
    ];
    return new LinkReference(reference.text, look.kindLabel, new LinkReferenceImage(look.icon), {
      mark: GitHubReferenceLooks.mark,
      state: GitHubReferenceLooks.stateOf(look),
      title: run.name,
      location: Resources.formatGitHubRunLocation(reference.owner, reference.repository, run.branch, run.commit),
      author: Object.isNull(author) ? null : new LinkReferenceAuthor(author.login, author.avatar),
      time: new Date(Object.isNull(finishedAt) ? run.startedAt : finishedAt),
      duration: Object.isNull(finishedAt) ? null : Math.round((finishedAt - run.startedAt) / Resources.millisecondsPerSecond),
      statuses,
      itemHref: run.url,
      locationHref: Resources.formatGitHubRepositoryAddress(host, reference.owner, reference.repository),
      authorHref: Object.isNull(author) ? null : GitHubReferenceLooks.addressOf(host, author)
    });
  }

  public static ofCommit(commit: HostCommit, look: GitHubLook): LinkReference {
    const { reference, author } = commit;
    const host: string = reference.place ?? Resources.gitHubHost;
    return new LinkReference(reference.text, look.kindLabel, new LinkReferenceImage(look.icon), {
      mark: GitHubReferenceLooks.mark,
      state: GitHubReferenceLooks.stateOf(look),
      title: commit.title,
      location: Resources.formatGitHubCommitLocation(reference.owner, reference.repository, commit.commit),
      author: Object.isNull(author) ? null : new LinkReferenceAuthor(author.login, author.avatar),
      time: new Date(commit.authoredAt),
      diff: Object.isNull(commit.changedFiles) ? null : new LinkReferenceDiff(commit.additions, commit.deletions, commit.changedFiles),
      itemHref: commit.url,
      locationHref: Resources.formatGitHubRepositoryAddress(host, reference.owner, reference.repository),
      authorHref: Object.isNull(author) || Object.isNull(author.url) ? null : author.url
    });
  }

  public static ofBranch(branch: HostBranch, look: GitHubLook): LinkReference {
    const { reference, author, pullRequest } = branch;
    const host: string = reference.place ?? Resources.gitHubHost;
    const repository: string = Resources.formatGitHubRepository(reference.owner, reference.repository);
    return new LinkReference(repository, look.kindLabel, new LinkReferenceImage(look.icon), {
      mark: GitHubReferenceLooks.mark,
      state: GitHubReferenceLooks.stateOf(look),
      title: reference.id,
      location: repository,
      author: Object.isNull(author) ? null : new LinkReferenceAuthor(author.login, author.avatar),
      time: new Date(branch.authoredAt),
      details: [
        new LinkReferenceDetail(Resources.latestCommitLabel, Resources.formatGitHubLatestCommit(branch.commit, branch.title)),
        ...Object.isNull(pullRequest) ? []
          : [new LinkReferenceDetail(Resources.pullRequestLabel, Resources.formatGitHubBranchPullRequest(pullRequest.reference.number, pullRequest.title))]
      ],
      action: Object.isNull(pullRequest) ? null : new LinkReferenceAction(Resources.formatGitHubOpenPullRequest(pullRequest.reference.number), pullRequest.url),
      itemHref: branch.url,
      locationHref: Resources.formatGitHubRepositoryAddress(host, reference.owner, reference.repository),
      authorHref: author?.url ?? null
    });
  }

  private static stateOf(look: GitHubLook): LinkReferenceState {
    return new LinkReferenceState(look.stateLabel, GitHubReferenceLooks.colorOf(look.light), GitHubReferenceLooks.colorOf(look.dark));
  }

  private static statusOf(text: string, look: GitHubLook): LinkReferenceStatus {
    return new LinkReferenceStatus(text, new LinkReferenceImage(look.icon), new LinkReferenceTone(look.light.color, look.dark.color));
  }

  private static diffOf(changes: HostChanges): LinkReferenceDiff | null {
    return changes.isCounted ? new LinkReferenceDiff(changes.additions, changes.deletions, changes.changedFiles) : null;
  }

  private static addressOf(host: string, person: HostPerson): string {
    return person.url ?? (person.login.endsWith(Resources.gitHubBotSuffix)
      ? Resources.formatGitHubAppAddress(host, person.login.slice(0, -Resources.gitHubBotSuffix.length))
      : Resources.formatGitHubPersonAddress(host, person.login));
  }

  private static colorOf(color: GitHubLookColor): LinkReferenceColor {
    return new LinkReferenceColor(color.color, color.background);
  }
}
