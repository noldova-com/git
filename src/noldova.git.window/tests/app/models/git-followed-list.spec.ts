/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitFollowedList } from "../../../src/app/models/git-followed-list.ts";
import { FollowedHost } from "../../fixtures/followed-host.fixture.ts";
import { PlainHost } from "../../fixtures/plain-host.fixture.ts";

describe("GitFollowedList", () => {
  const remote: GitRemote = new GitRemote("origin", "github.com", "example-owner/site", RemoteTransport.Https);

  it("follows the list or the review requests with its host, and leaves them once", () => {
    const host: FollowedHost = new FollowedHost();
    const lists: readonly GitFollowedList[] = [new GitFollowedList(host, "/work/site", remote, false), new GitFollowedList(host, "/work/site", remote, true)];

    for (const list of lists)
      list.leave();
    for (const list of lists)
      list.start();
    for (const list of [...lists, ...lists])
      list.leave();

    expect(host.calls).toEqual(["follow list /work/site example-owner/site", "follow reviews example-owner/site", "leave list /work/site example-owner/site",
      "leave reviews example-owner/site"]);
  });

  it("does nothing for a host that doesn't hear of changes", () => {
    const lists: readonly GitFollowedList[] = [false, true].map(t => new GitFollowedList(new PlainHost(), "/work/site", remote, t));

    expect(() => {
      for (const list of lists) {
        list.start();
        list.leave();
      }
    }).not.toThrow();
  });

  it("has one key for a repository's list whatever its folder or remote's name, and others for its review requests and another repository", () => {
    const host: FollowedHost = new FollowedHost();
    const key = (folder: string, where: GitRemote, isReviews: boolean): string => new GitFollowedList(host, folder, where, isReviews).key;
    const upstream: GitRemote = new GitRemote("upstream", "github.com", "example-owner/site", RemoteTransport.Ssh);
    const docs: GitRemote = new GitRemote("origin", "github.com", "example-owner/docs", RemoteTransport.Https);

    expect([key("/work/copy", upstream, false), key("/work/site", remote, true), key("/work/site", docs, false)].map(t => t === key("/work/site", remote, false)))
      .toEqual([true, false, false]);
  });
});
