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

  it("gives each same-named clone the last two folders of its own path, keeping the path's own separators, and none to the others", () => {
    expect([...GitRepositoryHints.of(["D:\\work\\agents\\ai\\context", "D:\\work\\agents\\ai\\review", "D:\\work\\context\\context"])])
      .toEqual([["D:\\work\\agents\\ai\\context", "ai\\context"], ["D:\\work\\context\\context", "context\\context"]]);
  });

  it("counts names that differ only in case as the same, as the Dashboard does", () => {
    expect([...GitRepositoryHints.of(["/home/one/API", "/home/two/api"])]).toEqual([["/home/one/API", "one/API"], ["/home/two/api", "two/api"]]);
  });

  it("gives a repository one folder down its whole path, leading separator included", () => {
    expect([...GitRepositoryHints.of(["/api", "/srv/api", "D:\\api"])]).toEqual([["/api", "/api"], ["/srv/api", "srv/api"], ["D:\\api", "D:\\api"]]);
  });

  it("gives no hint to a root, which has no folder to name, while a folder sharing its shown name still gets one", () => {
    expect([...GitRepositoryHints.of(["/", "/History"])]).toEqual([["/History", "/History"]]);
  });

  it("reads a folder written with a trailing separator as the folder, leaving the separator out of the hint", () => {
    expect([...GitRepositoryHints.of(["/a/one/api/", "/a/two/api"])]).toEqual([["/a/one/api/", "one/api"], ["/a/two/api", "two/api"]]);
  });
});
