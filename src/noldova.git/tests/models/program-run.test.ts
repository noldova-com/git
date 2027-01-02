/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { Access } from "../../src/enums/access.ts";
import { Program } from "../../src/enums/program.ts";
import { FolderNotAbsoluteException } from "../../src/exceptions/folder-not-absolute.exception.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { GitPath } from "../../src/models/git-path.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramRun } from "../../src/models/program-run.ts";

describe("ProgramRun", () => {
  const limits = new ProgramLimits(1, 1);
  const notAbsolute = (error: unknown, message: string, label: string, folder: string): boolean =>
    error instanceof FolderNotAbsoluteException && error.message === message && error.label === label && error.folder === folder;

  test("a git read names no git folder, so it never waits for a write", () => {
    const run = ProgramRun.readGit(new GitArguments(["status"]), "/work", limits);

    assert.equal(run.program, Program.Git);
    assert.equal(run.access, Access.Read);
    assert.deepEqual(run.arguments, ["status"]);
    assert.equal(run.workingFolder, "/work");
    assert.equal(run.gitFolder, null);
    assert.equal(run.commonGitFolder, null);
    assert.equal(run.limits, limits);
    assert.equal(run.signal, undefined);
  });

  test("a git write for a repository it makes names no git folder and isn't logged, and keeps the listener of its errors through a copy", () => {
    const signal = new AbortController().signal;
    const onErrors = (): void => undefined;

    const run = ProgramRun.newGit(new GitArguments(["clone", "--", "/a", "/b"]), "/", limits, onErrors, signal);

    assert.deepEqual([run.access, run.arguments, run.gitFolder, run.commonGitFolder, run.isLogged, run.onErrors, run.signal],
      [Access.Write, ["clone", "--", "/a", "/b"], null, null, false, onErrors, signal]);
    assert.deepEqual([run.withInput(Buffer.from("x")).onErrors, run.unlogged().onErrors, ProgramRun.readGit(new GitArguments(["status"]), "/work", limits).onErrors],
      [onErrors, onErrors, null]);
  });

  test("a run has no settings of its own and nothing of its own to compare last, unless given, and a copy keeps both", () => {
    const compare = (): Promise<void> => Promise.resolve();
    const run = ProgramRun.readGit(new GitArguments(["status"]), "/work", limits);
    const set = run.withVariables({ KEY: "value" }).comparing(compare).unlogged();

    assert.deepEqual([run.variables, run.compare, set.variables, set.compare, set.arguments], [{}, null, { KEY: "value" }, compare, ["status"]]);
  });

  test("a git write names its git folder and its common git folder", () => {
    const signal = new AbortController().signal;

    const run = ProgramRun.writeGit(new GitArguments(["add"]), "/work", "/repository/.git/worktrees/work", "/repository/.git", limits, signal);

    assert.equal(run.access, Access.Write);
    assert.equal(run.gitFolder, "/repository/.git/worktrees/work");
    assert.equal(run.commonGitFolder, "/repository/.git");
    assert.equal(run.signal, signal);
  });

  test("a git write names its paths literally through pathspec magic, and a read leaves them as they are", () => {
    const gitArguments = new GitArguments(["add"]).withPaths(["[ab].txt"]);

    assert.deepEqual(ProgramRun.writeGit(gitArguments, "/work", "/work/.git", "/work/.git", limits).arguments, ["add", "--", ":(literal)[ab].txt"]);
    assert.deepEqual(ProgramRun.readGit(gitArguments, "/work", limits).arguments, ["add", "--", "[ab].txt"]);
  });

  test("a git write of many paths sends them on its input, each literal and ended by a NUL, and none on its command line, with 10 ms more time for each", () => {
    const run = ProgramRun.writeGitPaths(new GitArguments(["add", "--all"]), ["[ab].txt", "a b/c.txt"], "/work", "/work/.git", "/work/.git", limits);

    assert.deepEqual([run.access, run.limits.milliseconds - limits.milliseconds, run.arguments, run.input.toString("utf8")],
      [Access.Write, 20, ["add", "--all", "--pathspec-from-file=-", "--pathspec-file-nul"], ":(literal)[ab].txt\u0000:(literal)a b/c.txt\u0000"]);
  });

  test("restores a rename with its original bytes between the literal prefix and the NUL", () => {
    const paths = [new GitPath("new", undefined), new GitPath("a�b", "Yf9i")];
    const run = ProgramRun.writeGitPaths(new GitArguments(["restore", "--staged"]), paths, "/work", "/work/.git", "/work/.git", limits);

    assert.deepEqual(run.input, Buffer.concat([Buffer.from(":(literal)new\u0000:(literal)a"), Buffer.from([0xff, 0x62, 0])]));
  });

  test("a gh run keeps its access and names no git folder", () => {
    const run = ProgramRun.runGh(Access.Write, ["pr", "create"], "/work", limits);

    assert.equal(run.program, Program.Gh);
    assert.equal(run.access, Access.Write);
    assert.deepEqual(run.arguments, ["pr", "create"]);
    assert.equal(run.commonGitFolder, null);
  });

  test("a working folder or a git folder that isn't absolute is refused", () => {
    assert.throws(() => ProgramRun.readGit(new GitArguments(["status"]), "work", limits), (error: unknown) => notAbsolute(error, "The working folder must be an absolute path.", "working folder", "work"));
    assert.throws(() => ProgramRun.writeGit(new GitArguments(["add"]), "/work", ".git", "/work/.git", limits), (error: unknown) => notAbsolute(error, "The git folder must be an absolute path.", "git folder", ".git"));
    assert.throws(() => ProgramRun.writeGit(new GitArguments(["add"]), "/work", "/work/.git", ".git", limits), (error: unknown) => notAbsolute(error, "The common git folder must be an absolute path.", "common git folder", ".git"));
    assert.throws(() => ProgramRun.runGh(Access.Read, ["pr", "view"], "", limits), (error: unknown) => notAbsolute(error, "The working folder must be an absolute path.", "working folder", ""));
  });
});
