/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { SaveFailedException } from "../../src/exceptions/save-failed.exception.ts";
import { FileCopier } from "../../src/services/file-copier.ts";
import { AccessLists } from "../fixtures/access-lists.fixture.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { MissingProgram } from "../fixtures/missing-program.fixture.ts";
import { ScriptedProcess } from "../fixtures/scripted-process.fixture.ts";
import { ScriptedPrograms } from "../fixtures/scripted-programs.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

describe("FileCopier", () => {
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let file: string;
  let copy: string;

  // Copies as cp does, clears nothing, and lists each file with the mark after its mode and its entry; ls fails where one of them is null.
  const copyingAndListing = (markOf: (target: string) => string | null, entryOf: (target: string) => string | null): ScriptedPrograms =>
    new ScriptedPrograms(async (program, files) => {
      if (program === "/bin/cp")
        await Promise.all(files.slice(1).map(t => copyFile(file, t)));
      if (program !== "/bin/ls")
        return ScriptedProcess.succeed();
      const listed = files.map(t => [markOf(t), entryOf(t)]);
      if (listed.flat().includes(null))
        return ScriptedProcess.fail();
      return ScriptedProcess.succeed(listed.map(([mark, entry]) => `-rw-r--r--${mark} 1 a${entry}\n`).join(""));
    });
  // Copies with each of the programs, all at once.
  const copyWithAsync = (platform: NodeJS.Platform, programs: readonly ScriptedPrograms[]): Promise<readonly boolean[]> =>
    Promise.all(programs.map((t, index) => new FileCopier(t, platform).copyAsync(file, path.join(path.dirname(file), `copies${index}`, "a.txt"))));
  const nothing = (): string => "";
  const isFile = (target: string): boolean => target.endsWith("a.txt");
  const isCopy = (target: string): boolean => isFile(target) && target.includes("copies");
  const isSource = (target: string): boolean => isFile(target) && !target.includes("copies");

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
    const programs = copyingAndListing(nothing, nothing);
    const folder = path.dirname(copy);

    assert.deepEqual([await new FileCopier(programs, "linux").copyAsync(file, copy), await readFile(copy, "utf8")], [true, "a\n"]);
    assert.equal(await new FileCopier(programs, "darwin").copyAsync(file, copy), true);
    assert.deepEqual(programs.asked, [["/bin/cp", "--preserve=all", "--", file, copy], ["/bin/ls", "-lndq", "--", file, copy],
      ["/bin/chmod", "-R", "-N", folder], ["/bin/ls", "-ledq", "--", folder], ["/bin/cp", "-p", "--", file, copy],
      ["/bin/ls", "-ledq", "--", file, copy]]);
  });

  test("says so on macOS when the copy's access control list isn't the file's, when its folder keeps one, or when one can't be read", async () => {
    const entries = [isFile, isCopy, isSource, (target: string): boolean => !isFile(target)]
      .map(hasEntry => (target: string): string => hasEntry(target) ? "\n 0: group:everyone allow read" : "");

    const copied = await copyWithAsync("darwin", [...entries, (): null => null].map(t => copyingAndListing(nothing, t)));

    assert.deepEqual(copied, [true, false, false, false, false]);
  });

  test("says so on Linux when the file or its copy has an access control list, or ls fails, and not for a security context", async () => {
    const marks = [(): string => ".", (target: string): string => isSource(target) ? "+" : "", (target: string): string => isCopy(target) ? "+" : "", (): string => "+",
      (): null => null];
    const copied = await copyWithAsync("linux", marks.map(t => copyingAndListing(t, nothing)));

    assert.deepEqual(copied, [true, false, false, false, false]);
  });

  test("makes a folder that takes no access control entry from the one it's in, so nobody else reads what is in it", async context => {
    context.skip(process.platform === "win32", "Windows has no private mode.");
    const parent = path.join(path.dirname(file), "shared");
    const folder = path.join(parent, "private");
    const inside = path.join(folder, "b.txt");
    cleanUps.add(() => AccessLists.clear(path.dirname(file)));
    await mkdir(parent);
    AccessLists.passOn(parent);

    assert.equal(await new FileCopier(supervisor.context, process.platform).makePrivateFolderAsync(folder), true);
    await writeFile(inside, "b\n", { mode: 0o600 });

    // On Linux the group's part of the mode is the mask that bounds every entry.
    assert.deepEqual([(await stat(folder)).mode & 0o777, (await stat(inside)).mode & 0o777], [0o700, 0o600]);
    if (process.platform === "darwin")
      assert.deepEqual([AccessLists.read(folder), AccessLists.read(inside)], ["", ""]);
  });

  test("makes no copy on Windows, and says so when the system's programs aren't there", async () => {
    const failing = new ScriptedPrograms(() => ScriptedProcess.fail());
    const missing = new MissingProgram();

    assert.deepEqual([await new FileCopier(failing, "win32").copyAsync(file, copy), failing.asked], [false, []]);
    for (const platform of ["linux", "darwin"] as const)
      assert.equal(await new FileCopier(missing, platform).copyAsync(file, copy), false, platform);
  });

  test("says so when cp fails, as on a disk that can't store the file's access control list, or can't be followed to its end", async () => {
    const programs = [
      () => ScriptedProcess.fail(`cp: preserving permissions for '${copy}': Operation not supported\n`),
      () => ScriptedProcess.fail("cp: 'No space left on device.txt': Permission denied\n"),
      () => ScriptedProcess.fail(),
      () => ScriptedProcess.breakOff("errors")
    ].map(t => new ScriptedPrograms(t));

    assert.deepEqual(await copyWithAsync("linux", programs), [false, false, false, false]);
  });

  test("says so on macOS when what the system's programs list can't be read to its end", async () => {
    assert.deepEqual(await copyWithAsync("darwin", [new ScriptedPrograms(() => ScriptedProcess.breakOff("output"))]), [false]);
  });

  test("refuses the save when cp says that the disk, or the person's share of it, is full", async () => {
    for (const reason of ["No space left on device", "Disk quota exceeded", "Disc quota exceeded", "Quota exceeded"]) {
      const programs = new ScriptedPrograms(() => ScriptedProcess.fail(`cp: error writing 'a.txt': ${reason}\ncp: more\n`));
      await assert.rejects(new FileCopier(programs, "linux").copyAsync(file, copy),
        (error: unknown) => error instanceof SaveFailedException && error.message.includes("is full"), reason);
    }
  });

  test("says so when the real cp fails", async context => {
    context.skip(process.platform === "win32", "Windows has no cp.");

    assert.equal(await new FileCopier(supervisor.context, process.platform).copyAsync(path.join(path.dirname(file), "missing.txt"), copy), false);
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
    const programs = new ScriptedPrograms(() => ScriptedProcess.succeed());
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
