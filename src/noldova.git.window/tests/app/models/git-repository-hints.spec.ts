/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitRepositoryHints } from "../../../src/app/models/git-repository-hints.ts";

describe("GitRepositoryHints", () => {
  it("gives no hint to repositories whose names differ", () => {
    expect([...GitRepositoryHints.of(["/work/api", "/work/web", "/home/a/site"])]).toEqual([]);
  });

  it("gives each same-named clone the last two folders of its parent's path, keeping the path's own separators, and none to the others", () => {
    expect([...GitRepositoryHints.of(["D:\\work\\agents\\ai\\context", "D:\\work\\agents\\ai\\review", "D:\\work\\context\\context"])])
      .toEqual([["D:\\work\\agents\\ai\\context", "agents\\ai"], ["D:\\work\\context\\context", "work\\context"]]);
  });

  it("counts names that differ only in case as the same, as the Dashboard does", () => {
    expect([...GitRepositoryHints.of(["/home/one/API", "/home/two/api"])]).toEqual([["/home/one/API", "home/one"], ["/home/two/api", "home/two"]]);
  });

  it("gives a parent of one folder that folder with its leading separator, and no hint to a repository at the top", () => {
    expect([...GitRepositoryHints.of(["/api", "/srv/api", "D:\\api"])]).toEqual([["/srv/api", "/srv"], ["D:\\api", "D:"]]);
  });

  it("reads a folder written with a trailing separator as the folder", () => {
    expect([...GitRepositoryHints.of(["/a/one/api/", "/a/two/api"])]).toEqual([["/a/one/api/", "a/one"], ["/a/two/api", "a/two"]]);
  });
});
