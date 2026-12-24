/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { ProcessExit } from "@noldova/desktop.runtime";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { StoredNameUnmatchedException } from "../../src/exceptions/stored-name-unmatched.exception.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { StoredNamesReader } from "../../src/services/stored-names.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { MissingProgram } from "../fixtures/missing-program.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("StoredNamesReader", () => {
  const cleanUps: CleanUps = new CleanUps();
  const none: ReadonlySet<string> = new Set();
  let top: string;
  let settings: Map<string, ProgramResult>;
  let reader: StoredNamesReader;

  const answer = (code: number, output: string, isTruncated: boolean = false): ProgramResult =>
    new ProgramResult(new ProcessExit(code, null), Buffer.from(output), Buffer.from("fatal: no\n"), isTruncated);

  const isConfigFailure = (error: unknown): boolean =>
    error instanceof GitFailedException && error.command === "config" && error.output?.text === "fatal: no\n";

  beforeEach(async () => {
    top = await realpath(await mkdtemp(path.join(tmpdir(), "git-stored-names-")));
    cleanUps.add(() => rm(top, { recursive: true, force: true }));
    await mkdir(path.join(top, "Docs"));
    await writeFile(path.join(top, "Docs", "Read.md"), "");
    await writeFile(path.join(top, "Docs", "cafe\u0301.md"), "");
    settings = new Map([["core.ignorecase", answer(0, "true\n")], ["core.precomposeUnicode", answer(1, "")]]);
    const runner = new ProgramRunner(new MissingProgram());
    vi.spyOn(runner, "runAsync").mockImplementation(run => {
      assert.deepEqual([run.workingFolder, run.arguments.slice(0, -1)], [top, ["config", "--type=bool", "--get"]]);
      return Promise.resolve(settings.get(run.arguments.at(-1) ?? "") ?? assert.fail("Another command ran."));
    });
    reader = new StoredNamesReader(runner);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("answers each path as the disk spells it when git ignores case, in the order asked", async () => {
    assert.deepEqual(await reader.readAsync(top, ["docs/READ.md", "Docs/Read.md"], none), ["Docs/Read.md", "Docs/Read.md"]);
  });

  test("keeps a path as asked when git minds case, and finds a decomposed name only when git composes names", async () => {
    settings.set("core.ignorecase", answer(0, "false\n"));
    assert.deepEqual(await reader.readAsync(top, ["docs/read.md", "Docs/caf\u00e9.md"], none), ["docs/read.md", "Docs/caf\u00e9.md"]);
    settings.set("core.precomposeUnicode", answer(0, "true\n"));

    assert.deepEqual(await reader.readAsync(top, ["docs/read.md", "Docs/caf\u00e9.md"], none), ["docs/read.md", "Docs/cafe\u0301.md"]);
  });

  test("answers a path that isn't on the disk as asked, and refuses it when git says it's there", async () => {
    const [gone, underFile] = ["docs/gone.md", "docs/read.md/a.md"];

    assert.deepEqual(await reader.readAsync(top, [gone, underFile], none), [gone, underFile]);
    await assert.rejects(reader.readAsync(top, [gone], new Set([gone])), t => t instanceof StoredNameUnmatchedException);
  });

  test("lists each folder once for all the paths in it", async () => {
    vi.mocked(readdir).mockClear();

    await reader.readAsync(top, ["docs/read.md", "docs/gone.md", "docs/other.md"], none);

    assert.deepEqual(vi.mocked(readdir).mock.calls.map(t => t[0]), [top, path.join(top, "Docs")]);
  });

  test("fails when git can't read a setting, or its answer was cut", async () => {
    for (const failed of [answer(128, ""), answer(0, "tr", true)]) {
      settings.set("core.ignorecase", failed);
      await assert.rejects(reader.readAsync(top, ["a.txt"], none), isConfigFailure);
    }
  });
});
