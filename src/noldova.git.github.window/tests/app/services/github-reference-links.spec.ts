/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { HostActivityReference, HostReference, ReferenceKind } from "@noldova/git.hosting.protocol";
import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitHubHome } from "../../../src/app/models/github-home.ts";
import type { GitHubReferenceLink } from "../../../src/app/models/github-reference-link.ts";
import { GitHubReferenceLinks } from "../../../src/app/services/github-reference-links.ts";

function idOf(link: GitHubReferenceLink): string | number {
  return link.reference instanceof HostReference ? link.reference.number : link.reference.id;
}

describe("GitHubReferenceLinks", () => {
  const read = (url: string): readonly (string | number)[] | null => {
    const link = GitHubReferenceLinks.of(url);
    return Object.isNull(link) ? null
      : [link.reference.host, link.reference.owner, link.reference.repository, idOf(link), link.kind, link.reference.text, link.key];
  };
  const places: ReadonlySet<string> = new Set(["ghe.example.com"]);
  const placed = (url: string): readonly (string | number | null)[] | null => {
    const link = GitHubReferenceLinks.of(url, places);
    return Object.isNull(link) ? null : [link.reference.place, link.reference.owner, link.reference.repository, idOf(link), link.kind, link.key];
  };

  it("reads an issue's and a pull request's address on a server an account is on, with that server as its place, and github.com's with none", () => {
    expect([
      placed("https://ghe.example.com/example-owner/example-repository/issues/3"),
      placed("https://GHE.Example.com/Example-Owner/example-repository/pull/4/"),
      placed("https://github.com/octocat/hello-world/issues/1")
    ]).toEqual([
      ["ghe.example.com", "example-owner", "example-repository", 3, ReferenceKind.Issue, "ghe.example.com/example-owner/example-repository#3"],
      ["ghe.example.com", "Example-Owner", "example-repository", 4, ReferenceKind.PullRequest, "ghe.example.com/example-owner/example-repository#4"],
      [null, "octocat", "hello-world", 1, ReferenceKind.Issue, "octocat/hello-world#1"]
    ]);
  });

  it("leaves a server no account is on a plain link, and a server's address with another port, scheme or user info", () => {
    expect([
      "https://other.example.org/example-owner/example-repository/issues/3",
      "https://ghe.example.com:8443/example-owner/example-repository/issues/3",
      "http://ghe.example.com/example-owner/example-repository/issues/3",
      "https://kim@ghe.example.com/example-owner/example-repository/issues/3",
      "https://ghe.example.com/example-owner/example-repository/pull/3/files"
    ].map(placed)).toEqual(new Array(5).fill(null));
    expect(read("https://ghe.example.com/example-owner/example-repository/issues/3")).toBeNull();
  });

  it("reads an issue's and a pull request's address, with a trailing slash, a query or a fragment, and the host in any case", () => {
    expect([
      read("https://github.com/octocat/hello-world/issues/1"),
      read("https://github.com/octocat/hello-world/pull/42"),
      read("https://github.com/octocat/hello-world/pull/42/"),
      read("https://github.com/octocat/hello-world/issues/7?tab=comments"),
      read("https://github.com/octocat/hello-world/issues/7#issuecomment-1"),
      read("HTTPS://GitHub.COM/Octocat/Hello.World_2/pull/9999999999")
    ]).toEqual([
      ["git-github", "octocat", "hello-world", 1, ReferenceKind.Issue, "octocat/hello-world#1", "octocat/hello-world#1"],
      ["git-github", "octocat", "hello-world", 42, ReferenceKind.PullRequest, "octocat/hello-world#42", "octocat/hello-world#42"],
      ["git-github", "octocat", "hello-world", 42, ReferenceKind.PullRequest, "octocat/hello-world#42", "octocat/hello-world#42"],
      ["git-github", "octocat", "hello-world", 7, ReferenceKind.Issue, "octocat/hello-world#7", "octocat/hello-world#7"],
      ["git-github", "octocat", "hello-world", 7, ReferenceKind.Issue, "octocat/hello-world#7", "octocat/hello-world#7"],
      ["git-github", "Octocat", "Hello.World_2", 9999999999, ReferenceKind.PullRequest, "Octocat/Hello.World_2#9999999999", "octocat/hello.world_2#9999999999"]
    ]);
  });

  it("reads a run's and a job's address as the run, and a commit's as the commit with its hash in lowercase, on github.com or a server's place", () => {
    const sha = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
    expect([
      read("https://github.com/octocat/hello-world/actions/runs/30433642"),
      read("https://github.com/octocat/hello-world/actions/runs/30433642/job/85000000001/"),
      read(`https://github.com/octocat/hello-world/commit/${sha.toUpperCase()}`),
      read("https://github.com/octocat/hello-world/commit/6dcb09b?diff=split"),
      placed("https://ghe.example.com/example-owner/example-repository/actions/runs/7"),
      placed(`https://ghe.example.com/example-owner/example-repository/commit/${sha}`)
    ]).toEqual([
      ["git-github", "octocat", "hello-world", "30433642", ReferenceKind.Run, "octocat/hello-world run 30433642", "octocat/hello-world run 30433642"],
      ["git-github", "octocat", "hello-world", "30433642", ReferenceKind.Run, "octocat/hello-world run 30433642", "octocat/hello-world run 30433642"],
      ["git-github", "octocat", "hello-world", sha, ReferenceKind.Commit, "octocat/hello-world@6dcb09b", `octocat/hello-world commit ${sha}`],
      ["git-github", "octocat", "hello-world", "6dcb09b", ReferenceKind.Commit, "octocat/hello-world@6dcb09b", "octocat/hello-world commit 6dcb09b"],
      ["ghe.example.com", "example-owner", "example-repository", "7", ReferenceKind.Run, "ghe.example.com/example-owner/example-repository run 7"],
      ["ghe.example.com", "example-owner", "example-repository", sha, ReferenceKind.Commit, `ghe.example.com/example-owner/example-repository commit ${sha}`]
    ]);
    expect(GitHubReferenceLinks.of("https://github.com/octocat/hello-world/actions/runs/7")?.reference).toBeInstanceOf(HostActivityReference);
  });

  it("reads the whole address after tree as a branch's name, slashes, case and signs kept, on github.com or a server's place", () => {
    expect([
      read("https://github.com/Octocat/hello-world/tree/main"),
      read("https://github.com/octocat/hello-world/tree/Feature/greeting/?tab=readme-ov-file#usage"),
      read("https://github.com/octocat/hello-world/tree/fix/%237%2Fa"),
      placed("https://ghe.example.com/example-owner/example-repository/tree/main/src")
    ]).toEqual([
      ["git-github", "Octocat", "hello-world", "main", ReferenceKind.Branch, "Octocat/hello-world:main", "octocat/hello-world branch main"],
      ["git-github", "octocat", "hello-world", "Feature/greeting", ReferenceKind.Branch, "octocat/hello-world:Feature/greeting",
        "octocat/hello-world branch Feature/greeting"],
      ["git-github", "octocat", "hello-world", "fix/#7/a", ReferenceKind.Branch, "octocat/hello-world:fix/#7/a", "octocat/hello-world branch fix/#7/a"],
      ["ghe.example.com", "example-owner", "example-repository", "main/src", ReferenceKind.Branch,
        "ghe.example.com/example-owner/example-repository branch main/src"]
    ]);
  });

  it("leaves a tree's address without a name, with one Git doesn't allow or with a broken escape, and a file's address a plain link", () => {
    expect(["tree", "tree/", "tree//main", "tree/main//", "tree/a%20b", "tree/a..b", "tree/%2e%2e%2fissues", "tree/%", "tree/%ff", "blob/main/README.md", "trees/main"]
      .map(t => read(`https://github.com/octocat/hello-world/${t}`))).toEqual(new Array(11).fill(null));
  });

  it("leaves a run's or a commit's address that isn't one a plain link: no id, a bad id, a job without its id, another page or a short or long hash", () => {
    expect([
      "https://github.com/octocat/hello-world/actions",
      "https://github.com/octocat/hello-world/actions/runs",
      "https://github.com/octocat/hello-world/actions/runs/0",
      "https://github.com/octocat/hello-world/actions/runs/123456789012345678901",
      "https://github.com/octocat/hello-world/actions/runs/1/job",
      "https://github.com/octocat/hello-world/actions/runs/1/job/x",
      "https://github.com/octocat/hello-world/actions/runs/1/attempts/2",
      "https://github.com/octocat/hello-world/actions/runs/1/job/2/extra",
      "https://github.com/octocat/hello-world/actions/workflows/ci.yml",
      "https://github.com/octocat/hello-world/commit",
      "https://github.com/octocat/hello-world/commit/6dcb09",
      "https://github.com/octocat/hello-world/commit/6dcb09z",
      `https://github.com/octocat/hello-world/commit/${"a".repeat(41)}`,
      "https://github.com/octocat/hello-world/commit/6dcb09b/files",
      "https://github.com/octo_cat/hello-world/commit/6dcb09b"
    ].map(read)).toEqual(new Array(15).fill(null));
  });

  it("leaves every other address on github.com a plain link: a repository, a pull request's files, a short path, and a number out of range", () => {
    expect([
      "https://github.com/",
      "https://github.com/octocat",
      "https://github.com/octocat/hello-world",
      "https://github.com/octocat/hello-world/issues",
      "https://github.com/octocat/hello-world/issues/",
      "https://github.com/octocat/hello-world/pull/42/files",
      "https://github.com/octocat/hello-world/pull/42//",
      "https://github.com/octocat/hello-world/issues/0",
      "https://github.com/octocat/hello-world/issues/012",
      "https://github.com/octocat/hello-world/issues/12345678901",
      "https://github.com/octocat/hello-world/issues/1e3",
      "https://github.com//hello-world/issues/1"
    ].map(read)).toEqual(new Array(12).fill(null));
  });

  it("leaves another scheme, host, port or user info a plain link, and an owner or repository GitHub doesn't allow", () => {
    expect([
      "http://github.com/octocat/hello-world/issues/1",
      "https://gitlab.com/octocat/hello-world/issues/1",
      "https://github.com.example/octocat/hello-world/issues/1",
      "https://www.github.com/octocat/hello-world/issues/1",
      "https://github.com:8443/octocat/hello-world/issues/1",
      "https://monalisa@github.com/octocat/hello-world/issues/1",
      "https://:secret@github.com/octocat/hello-world/issues/1",
      "github.com/octocat/hello-world/issues/1",
      "https://github.com/-octocat/hello-world/issues/1",
      "https://github.com/octo_cat/hello-world/issues/1",
      `https://github.com/${"a".repeat(40)}/hello-world/issues/1`,
      "https://github.com/octocat/../issues/1",
      "https://github.com/octocat/%2E%2E/issues/1",
      "https://github.com/octocat/hello%20world/issues/1",
      `https://github.com/octocat/${"r".repeat(101)}/issues/1`
    ].map(read)).toEqual(new Array(15).fill(null));
  });

  it("reads an address on any server as that server's, a github.com address with no place, and none on a host that can't be a server", () => {
    expect([
      "https://other.example.org:8443/example-owner/example-repository/issues/3",
      "https://GitHub.com/octocat/hello-world/pull/4",
      "https://[::1]/octocat/hello-world/issues/1",
      "https://a_b.example.com/octocat/hello-world/issues/1",
      "docs/readme.md"
    ].map(t => GitHubReferenceLinks.ofAnyServer(t)?.reference.place)).toEqual(["other.example.org:8443", null, undefined, undefined, undefined]);
  });

  describe("in a reply's text", () => {
    const home = new GitHubHome("noldova-com/teamrun");
    const found = (text: string, repository: GitHubHome | null = null): readonly string[][] =>
      GitHubReferenceLinks.inText(text, repository).map(t => [text.slice(t.start, t.start + t.length), t.url]);

    it("finds owner/repo#N anywhere in the text, as a link to the item that GitHub sends on to a pull request when it is one", () => {
      expect(found("See octocat/hello-world#1, and octo-cat/Hello.World_2#42.")).toEqual([
        ["octocat/hello-world#1", "https://github.com/octocat/hello-world/issues/1"],
        ["octo-cat/Hello.World_2#42", "https://github.com/octo-cat/Hello.World_2/issues/42"]
      ]);
      expect(found("(octocat/hello-world#1761)\nnoldova-com/git#9")).toEqual([
        ["octocat/hello-world#1761", "https://github.com/octocat/hello-world/issues/1761"],
        ["noldova-com/git#9", "https://github.com/noldova-com/git/issues/9"]
      ]);
    });

    it("finds #N only when the chat's repository is known, as that repository's item, and keeps owner/repo#N beside it", () => {
      expect([found("Fixed in #12 and (#7)."), found("Fixed in #12 and (#7).", home), found("See octocat/hello-world#1 and #2.", home)]).toEqual([[], [
        ["#12", "https://github.com/noldova-com/teamrun/issues/12"],
        ["#7", "https://github.com/noldova-com/teamrun/issues/7"]
      ], [
        ["octocat/hello-world#1", "https://github.com/octocat/hello-world/issues/1"],
        ["#2", "https://github.com/noldova-com/teamrun/issues/2"]
      ]]);
    });

    it("finds owner/repo@sha in the text as the commit's address, beside #N in the order they come, on the chat's server", () => {
      expect([found("Landed as octocat/hello-world@6dcb09B, after #12.", home),
        found("Fixed by example-owner/example-repository@6dcb09b5b57875f334f61aebed695e2e4193db5e.", new GitHubHome("example-owner/x", "ghe.example.com"))])
        .toEqual([[
          ["octocat/hello-world@6dcb09B", "https://github.com/octocat/hello-world/commit/6dcb09B"],
          ["#12", "https://github.com/noldova-com/teamrun/issues/12"]
        ], [[
          "example-owner/example-repository@6dcb09b5b57875f334f61aebed695e2e4193db5e",
          "https://ghe.example.com/example-owner/example-repository/commit/6dcb09b5b57875f334f61aebed695e2e4193db5e"
        ]]]);
    });

    it("finds no owner/repo@sha glued to a word, a path or an address, none with a hash GitHub doesn't give, and none for a tag or a version", () => {
      expect([
        "word_octocat/x@6dcb09b", "a/b/c@6dcb09b", "kim@octocat/x@6dcb09b", "octocat/x@6dcb09", "octocat/x@6dcb09g", `octocat/x@${"a".repeat(41)}`,
        "octocat/x@6dcb09b-1", "actions/checkout@v4", "octocat/..@6dcb09b", "-octocat/x@6dcb09b", "octocat/x@"
      ].map(t => found(t, home))).toEqual(new Array(11).fill([]));
    });

    it("links #N and owner/repo#N in a GitHub Enterprise repository's text to that server's items", () => {
      expect(found("Fixed in #12, see octocat/hello-world#1.", new GitHubHome("example-owner/example-repository", "ghe.example.com"))).toEqual([
        ["#12", "https://ghe.example.com/example-owner/example-repository/issues/12"],
        ["octocat/hello-world#1", "https://ghe.example.com/octocat/hello-world/issues/1"]
      ]);
    });

    it("finds no reference glued to a word, a path, an address or an entity, none with a number GitHub doesn't give, and no repository GitHub doesn't allow", () => {
      expect([
        "C#1", "word_octocat/x#1", "a/b/c#1", "example.com/a#1", "x.y/z#1", "#octocat/x#1", "octocat/x#12abc", "octocat/x#12-3", "octocat/x##12", "octocat/x#0",
        "octocat/x#012", "octocat/x#12345678901", "octocat/..#1", "octocat/.#1", "-octocat/x#1", "octocat/x#", "&#12;", "##12", "#12abc", "#0"
      ].map(t => found(t, home))).toEqual(new Array(20).fill([]));
    });

    it("takes the chat's repository from a GitHub remote's owner/repository path, and none from another host, a remote without a path or another path", () => {
      const remote = (host: string | null, path: string | null): GitRemote => new GitRemote("origin", host, path, RemoteTransport.Https);
      expect([
        remote("github.com", "noldova-com/teamrun"), null, remote("gitlab.com", "noldova-com/teamrun"), remote(null, null), remote("github.com", null),
        remote("github.com", "group/sub/teamrun"), remote("github.com", "octo_cat/teamrun"), remote("github.com", "noldova-com")
      ].map(t => GitHubReferenceLinks.homeOf(t))).toEqual([home, null, null, null, null, null, null, null]);
    });

    it("takes an Enterprise remote's repository, with its server as the place, only while an account is on that server", () => {
      const enterprise = new GitRemote("origin", "GHE.example.com", "example-owner/example-repository", RemoteTransport.Https);
      expect([GitHubReferenceLinks.homeOf(enterprise, places), GitHubReferenceLinks.homeOf(enterprise), GitHubReferenceLinks.homeOf(
        new GitRemote("origin", "ghe.example.com", "group/sub/repository", RemoteTransport.Https), places)])
        .toEqual([new GitHubHome("example-owner/example-repository", "ghe.example.com"), null, null]);
    });
  });
});
