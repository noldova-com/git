/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { type IRuntimePartContext, type OwnedProcess, ProcessRequest } from "@noldova/desktop.runtime";

import { FileCopier } from "../../src/services/file-copier.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { MissingProgram } from "../fixtures/missing-program.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("FileCopier", () => {
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let file: string;
  let copy: string;

  // Runs a script of Node's in place of each system program, and keeps what was asked.
  class NodePrograms implements Pick<IRuntimePartContext, "startProcessAsync"> {
    public readonly asked: (readonly string[])[] = [];
    private readonly script: string;

    public constructor(script: string) {
      this.script = script;
    }

    public async startProcessAsync(request: ProcessRequest): Promise<OwnedProcess> {
      this.asked.push([request.program, ...request.arguments]);
      const scriptArguments = ["--eval", this.script, "--", ...request.arguments.slice(-2)];
      return await supervisor.context.startProcessAsync(
        new ProcessRequest(process.execPath, scriptArguments, request.workingFolder, request.environment, [], request.signal));
    }
  }

  // Copies as cp does, and lists a file with the entry that the script's expression gives its path.
  const copyingAndListing = (entry: string): NodePrograms => new NodePrograms("const [first, target] = process.argv.slice(-2); "
    + `if (first === "--") console.log("-rw-r--r--+ 1 a\\n" + (${entry})); else fs.copyFileSync(first, target);`);

  beforeEach(async () => {
    supervisor = await DesktopFixture.createAsync({ PATH: process.env["PATH"] ?? "" });
    cleanUps.add(() => supervisor.disposeAsync());
    file = path.join(path.dirname(supervisor.workFolder), "a.txt");
    copy = path.join(path.dirname(file), "copies", "a.txt");
    vi.mocked(rm).mockReset();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, "a\n");
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  test("asks the system's cp for everything the file keeps, with the paths after --, on Linux and macOS", async () => {
    const programs = copyingAndListing("''");

    assert.deepEqual([await new FileCopier(programs, "linux").copyAsync(file, copy), await readFile(copy, "utf8")], [true, "a\n"]);
    assert.equal(await new FileCopier(programs, "darwin").copyAsync(file, copy), true);
    assert.deepEqual(programs.asked, [["/bin/cp", "--preserve=all", "--", file, copy], ["/bin/cp", "-p", "--", file, copy],
      ["/bin/ls", "-leq", "--", file], ["/bin/ls", "-leq", "--", copy]]);
  });

  test("says so on macOS when the copy's access control list isn't the file's, or can't be read", async () => {
    const entry = "' 0: group:everyone allow read'";
    const onlyOne = (hasCopy: boolean): string => `target.includes("copies") === ${hasCopy} ? ${entry} : ''`;
    const programs = [entry, onlyOne(true), onlyOne(false), "process.exit(1)"].map(t => new FileCopier(copyingAndListing(t), "darwin"));

    const copied: boolean[] = [];
    for (const copier of programs)
      copied.push(await copier.copyAsync(file, copy));

    assert.deepEqual(copied, [true, false, false, false]);
  });

  test("says so with the real cp on macOS when the file or its copy inherits an access control entry from its folder", async context => {
    context.skip(process.platform !== "darwin", "Only macOS passes access control entries on this way.");
    const copier = new FileCopier(supervisor.context, process.platform);
    const folder = path.join(path.dirname(file), "shared");
    const inheriting = path.join(folder, "b.txt");
    const entry = "everyone allow read,file_inherit";
    cleanUps.add(() => {
      execFileSync("/bin/chmod", ["-R", "-N", path.dirname(file)]);
      return Promise.resolve();
    });
    await mkdir(folder);
    execFileSync("/bin/chmod", ["+a", entry, folder]);
    await writeFile(inheriting, "b\n");

    const ofInheriting = await copier.copyAsync(inheriting, copy);
    await copier.removeAsync(path.dirname(copy));
    await mkdir(path.dirname(copy));
    execFileSync("/bin/chmod", ["+a", entry, path.dirname(copy)]);
    const intoPassingOn = await copier.copyAsync(file, copy);

    assert.deepEqual([ofInheriting, intoPassingOn], [false, false]);
  });

  test("makes no copy on Windows, and says so when cp fails or isn't there", async () => {
    const failing = new NodePrograms("process.exitCode = 1");
    const missing = new MissingProgram();

    assert.deepEqual([await new FileCopier(failing, "win32").copyAsync(file, copy), failing.asked], [false, []]);
    assert.equal(await new FileCopier(failing, "linux").copyAsync(file, copy), false);
    assert.equal(await new FileCopier(missing, "linux").copyAsync(file, copy), false);
  });

  test("keeps the mode and the time with the real cp, and on macOS the extended attributes, the flags and the access control list", async context => {
    context.skip(process.platform === "win32", "Windows has no cp.");
    const isMac = process.platform === "darwin";
    const copier = new FileCopier(supervisor.context, process.platform);
    await utimes(file, 1_000_000, 1_000_000);
    await chmod(file, 0o640);
    const run = (program: string, ...programArguments: readonly string[]): string => execFileSync(program, programArguments, { encoding: "utf8" });
    if (isMac) {
      cleanUps.add(() => {
        execFileSync("/bin/sh", ["-c", "/bin/chmod -R -N \"$1\"", "sh", path.dirname(file)]);
        return Promise.resolve();
      });
      run("/usr/bin/xattr", "-w", "user.mark", "kept", file);
      run("/usr/bin/chflags", "hidden", file);
      run("/bin/chmod", "+a", "everyone deny delete", file);
    }

    assert.equal(await copier.copyAsync(file, copy), true);
    const { mode, mtimeMs } = await stat(copy);
    assert.deepEqual([mode & 0o777, mtimeMs, (await stat(path.dirname(copy))).mode & 0o777], [0o640, 1_000_000_000, 0o700]);
    if (isMac) {
      assert.deepEqual([run("/usr/bin/xattr", "-p", "user.mark", copy), run("/usr/bin/stat", "-f", "%Sf", copy)], ["kept\n", "hidden\n"]);
      assert.match(run("/bin/ls", "-le", copy), /everyone deny delete/u);
    }
    await copier.removeAsync(path.dirname(copy));

    assert.deepEqual([(await readdir(path.dirname(file))).includes("copies"), await readFile(file, "utf8")], [false, "a\n"]);
  });

  test("removes a copy, or none, and clears the access control list of one the system won't delete before it tries again", async () => {
    const programs = new NodePrograms("");
    const copier = new FileCopier(programs, "darwin");
    const folder = path.dirname(copy);
    await copier.removeAsync(folder);
    await mkdir(folder);
    await writeFile(copy, "a\n");
    const before = programs.asked.length;
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error("The system refused."), { code: "EACCES" }));

    await copier.removeAsync(folder);

    assert.deepEqual([before, programs.asked], [0, [["/bin/chmod", "-R", "-N", folder]]]);
    await assert.rejects(readdir(folder), { code: "ENOENT" });
  });

  test("passes on a failure to remove a copy that isn't a refusal", async () => {
    const broken = Object.assign(new Error("The disk failed."), { code: "EIO" });
    vi.mocked(rm).mockRejectedValueOnce(broken);

    await assert.rejects(new FileCopier(supervisor.context, process.platform).removeAsync(path.dirname(copy)), (error: unknown) => error === broken);
  });
});
