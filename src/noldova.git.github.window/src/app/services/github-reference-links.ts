/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostReference, ReferenceKind } from "@noldova/git.hosting.protocol";
import type { GitRemote } from "@noldova/git.protocol";
import { LinkReferenceMatch } from "@noldova/ui.components.angular";

import { Resources } from "../../resources.ts";
import { GitHubHome } from "../models/github-home.ts";
import { GitHubReferenceLink } from "../models/github-reference-link.ts";
import { GitHubAccountList } from "./github-account-list.ts";

export class GitHubReferenceLinks {
  private static readonly kinds: ReadonlyMap<string, ReferenceKind> = new Map([
    [Resources.gitHubIssuesSegment, ReferenceKind.Issue],
    [Resources.gitHubPullSegment, ReferenceKind.PullRequest]
  ]);

  public static of(url: string, places: ReadonlySet<string> = new Set()): GitHubReferenceLink | null {
    const address = URL.parse(url);
    const host: string = address?.host.toLowerCase() ?? String.empty;
    const place: string | null | undefined = host === Resources.gitHubHost ? null : places.has(host) ? host : undefined;
    if (Object.isNull(address) || Object.isUndefined(place) || address.protocol !== Resources.gitHubReferenceProtocol || address.username.length > 0
      || address.password.length > 0)
      return null;
    const segments = address.pathname.split(Resources.slash).slice(1);
    if (segments.at(-1) === String.empty)
      segments.pop();
    const [owner = String.empty, repository = String.empty, segment = String.empty, number = String.empty, ...rest] = segments;
    const kind = GitHubReferenceLinks.kinds.get(segment);
    if (Object.isUndefined(kind) || rest.length > 0 || !Resources.gitHubOwnerPattern.test(owner)
      || !Resources.gitHubRepositoryPattern.test(repository) || !Resources.gitHubNumberPattern.test(number))
      return null;
    return new GitHubReferenceLink(new HostReference(GitHubNames.moduleId, owner, repository, Number(number), undefined, place), kind);
  }

  public static ofAnyServer(url: string): GitHubReferenceLink | null {
    const host: string = URL.parse(url)?.host.toLowerCase() ?? String.empty;
    return GitHubReferenceLinks.of(url, Resources.gitHubServerPattern.test(host) ? new Set([host]) : new Set());
  }

  public static inText(text: string, home: GitHubHome | null = null): readonly LinkReferenceMatch[] {
    const host: string = home?.place ?? Resources.gitHubHost;
    return [...text.matchAll(Resources.gitHubTextReferencePattern)].flatMap(t => {
      const reference = !t[0].startsWith(Resources.gitHubTextNumberMark) ? t[0] : Object.isNull(home) ? null : `${home.path}${t[0]}`;
      return Object.isNull(reference) ? [] : [new LinkReferenceMatch(t.index, t[0].length, Resources.formatGitHubTextAddress(reference, host))];
    });
  }

  public static homeOf(remote: GitRemote | null, places: ReadonlySet<string> = new Set()): GitHubHome | null {
    if (Object.isNull(remote) || Object.isNull(remote.host) || Object.isNull(remote.path) || !Resources.gitHubHomePattern.test(remote.path))
      return null;
    const place: string | null = GitHubAccountList.placeOf(remote);
    return Object.isNull(place) || places.has(place) ? new GitHubHome(remote.path, place) : null;
  }
}
