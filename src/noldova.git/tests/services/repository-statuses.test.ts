/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { FailureCode } from "@noldova/git.protocol";

import { AppDatabases } from "../../src/services/app-databases.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { KeyQueue } from "../../src/services/key-queue.ts";
import { PushedMessagesReader } from "../../src/services/pushed-messages.reader.ts";
import { RemoteReader } from "../../src/services/remote.reader.ts";
import { RepositoryStatuses } from "../../src/services/repository-statuses.ts";
import { RepositoryReader } from "../../src/services/repository.reader.ts";
import { StatusReader } from "../../src/services/status.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("RepositoryStatuses", () => {
  const signal = new AbortController().signal;
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let statuses: RepositoryStatuses;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
    storage = await DesktopStorage.createAsync();
  });

  afterAll(async () => {
    await Promise.all([storage.disposeAsync(), template.disposeAsync()]);
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ScriptedRunnerFixture(supervisor.context);
    statuses = new RepositoryStatuses(new RepositoryReader(runner, new GitVersionReader(runner)), new StatusReader(runner, AppDatabases.none), new RemoteReader(runner),
      new PushedMessagesReader(runner), new KeyQueue());
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const failure = (code: DesktopCode, gitCode: FailureCode): ((error: unknown) => boolean) => (error: unknown): boolean => {
    assert.ok(error instanceof MethodFailureException);
    assert.equal(error.failure.code, code);
    assert.equal(error.failure.details?.["code"], gitCode);
    return true;
  };

  test("reads a repository's status, and fails a folder that isn't absolute or isn't in a repository as git.status does", async () => {
    await repository.writeAsync("a.txt", "changed\n");

    const status = await statuses.readStatusAsync(repository.folder, signal);

    assert.deepEqual([status.branch, status.entries.map(t => t.path)], ["main", ["a.txt"]]);
    await assert.rejects(statuses.readStatusAsync("relative", signal), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    await assert.rejects(statuses.readStatusAsync(repository.home, signal), failure(DesktopCode.NotFound, FailureCode.NotRepository));
  });

  test("reads a remote by its name, whatever remote the branch works with", async () => {
    await repository.runGitAsync(["remote", "add", "origin", "https://host.example/team/repo.git"]);
    await repository.runGitAsync(["remote", "add", "upstream", "https://host.example/upstream-team/repo.git"]);

    const untracked = [(await statuses.readStatusAsync(repository.folder, signal)).remote, await statuses.readRemoteAsync(repository.folder, "origin", signal)];
    await repository.runGitAsync(["config", "branch.main.remote", "upstream"]);
    const tracking = [(await statuses.readStatusAsync(repository.folder, signal)).remote, await statuses.readRemoteAsync(repository.folder, "origin", signal)];

    assert.deepEqual([...untracked, ...tracking].map(t => t?.path ?? null), [null, "team/repo", "upstream-team/repo", "team/repo"]);
    assert.equal(await statuses.readRemoteAsync(repository.folder, "fork", signal), null);
    await assert.rejects(statuses.readRemoteAsync("relative", "origin", signal), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    await assert.rejects(statuses.readRemoteAsync(repository.home, "origin", signal), failure(DesktopCode.NotFound, FailureCode.NotRepository));
  });

  test("reads a remote's user name by the remote's name, and fails a folder that isn't absolute or isn't in a repository as git.status does", async () => {
    await repository.runGitAsync(["remote", "add", "origin", "https://kim@host.example/team/repo.git"]);
    await repository.runGitAsync(["remote", "add", "upstream", "https://host.example/upstream-team/repo.git"]);

    assert.deepEqual([await statuses.readRemoteUserAsync(repository.folder, "origin", signal), await statuses.readRemoteUserAsync(repository.folder, "upstream", signal)],
      ["kim", null]);
    await assert.rejects(statuses.readRemoteUserAsync("relative", "origin", signal), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    await assert.rejects(statuses.readRemoteUserAsync(repository.home, "origin", signal), failure(DesktopCode.NotFound, FailureCode.NotRepository));
  });

  const commitAsync = async (message: string): Promise<string> => {
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", message]);
    return (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
  };

  const makePartialAsync = async (host: RepositoryFixture): Promise<{ readonly asked: string }> => {
    const asked = path.join(host.folder, "asked.txt");
    await host.runGitAsync(["config", "uploadpack.allowFilter", "true"]);
    for (const setting of [["core.repositoryFormatVersion", "1"], ["extensions.partialClone", "origin"], ["remote.origin.url", host.folder],
      ["remote.origin.promisor", "true"], ["remote.origin.partialCloneFilter", "blob:none"],
      ["remote.origin.uploadPack", `echo asked >> '${asked.replaceAll("\\", "/")}'; git-upload-pack`]])
      await repository.runGitAsync(["config", ...setting]);
    return { asked };
  };

  test("reads the whole messages of the commits a push brought, newest first, without those another remote branch has", async () => {
    const start = await commitAsync("On main #1");
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", start]);
    await repository.runGitAsync(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    const other = await commitAsync("On another branch #2");
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/other/fix", other]);
    await commitAsync("First\n\nCloses #3.");
    const pushed = await commitAsync("Second #4");
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/fix", pushed]);

    assert.deepEqual(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", pushed, signal), ["Second #4\n", "First\n\nCloses #3.\n"]);
    assert.deepEqual(await statuses.readPushedMessagesAsync(repository.folder, "origin", "other/fix", other, signal), []);
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", pushed]);
    assert.deepEqual(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", pushed, signal), []);
  });

  test("leaves out what the branch had before the push, also a commit that a force push only copied", async () => {
    const start = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", start]);
    const first = await commitAsync("First #3");
    const second = await commitAsync("Second, for #3 again");
    const read = (commit: string, previous?: string | null): Promise<readonly string[] | null> =>
      statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", commit, signal, previous);
    assert.deepEqual([await read(second, first), await read(second, null), await read(second), await read(first, second), await read(second, second)],
      [["Second, for #3 again\n"], ["Second, for #3 again\n", "First #3\n"], ["Second, for #3 again\n", "First #3\n"], [], []]);

    await repository.runGitAsync(["reset", "--quiet", "--hard", start]);
    const onto = await commitAsync("On main");
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", onto]);
    await repository.runGitAsync(["cherry-pick", "--allow-empty", first, second]);
    await repository.runGitAsync(["commit", "--quiet", "--amend", "--allow-empty", "-m", "Second, now for #4"]);
    const rebased = await commitAsync("Third #5");

    assert.notEqual((await repository.runGitAsync(["rev-parse", `${rebased}~2`])).trim(), first);
    assert.deepEqual([await read(rebased, second), await read(rebased)],
      [["Third #5\n", "Second, now for #4\n"], ["Third #5\n", "Second, now for #4\n", "First #3\n"]]);
  });

  const commitLongAsync = async (length: number): Promise<string> => {
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-F", "-"], `${"x".repeat(length - 1)}\n`);
    return (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
  };

  const rebaseAsync = async (start: string, ...commits: readonly string[]): Promise<void> => {
    await repository.runGitAsync(["reset", "--quiet", "--hard", start]);
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", await commitAsync("On main")]);
    await repository.runGitAsync(["cherry-pick", "--allow-empty", ...commits]);
  };

  test("counts a commit with the message of a lost one as new when its author or the author's time differs", async () => {
    const start = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const previous = await commitAsync("Same #3");
    await rebaseAsync(start, previous);
    const read = async (): Promise<readonly string[] | null> =>
      statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", (await repository.runGitAsync(["rev-parse", "HEAD"])).trim(), signal, previous);
    const counted = [await read()];

    for (const choice of [["--author=Lee <lee@example.invalid>", "-m", "Same #3"], ["--date=2001-02-03T04:05:06Z", "-m", "Same #3"], ["-m", "Another #4"]]) {
      await repository.runGitAsync(["commit", "--quiet", "--allow-empty", ...choice]);
      counted.push(await read());
    }

    assert.deepEqual(counted, [[], ["Same #3\n"], ["Same #3\n", "Same #3\n"], ["Another #4\n", "Same #3\n", "Same #3\n"]]);
  });

  test("knows a copied commit below lost ones whose messages are longer than what it reads at once", async () => {
    const start = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const first = await commitAsync("First #3");
    for (const length of [600 * 1024, 600 * 1024, 1024 * 1024])
      await commitLongAsync(length);
    const previous = await commitAsync("Lost");
    await rebaseAsync(start, first);
    const pushed = await commitAsync("New #3");

    assert.deepEqual(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", pushed, signal, previous), ["New #3\n"]);
  });

  test("reads the longest message that fits with and without a previous commit, and knows its copy", async () => {
    const length = 1024 * 1024 - 42;
    const start = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", start]);
    const long = await commitLongAsync(length);
    const read = async (commit: string, previous?: string | null): Promise<readonly number[] | undefined> =>
      (await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", commit, signal, previous))?.map(t => t.length);

    assert.deepEqual([await read(long), await read(long, null), await read(long, start)], [[length], [length], [length]]);
    await rebaseAsync(start, long);
    const copy = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    assert.notEqual(copy, long);
    assert.deepEqual([await read(copy), await read(copy, long)], [[length], []]);
  });

  test("gives no messages when a commit goes during the read, and fails when the authors can't be compared", async () => {
    const start = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    const previous = await commitAsync("First #3");
    await rebaseAsync(start, previous);
    const pushed = await commitAsync("New #4");
    const read = (): Promise<readonly string[] | null> => statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", pushed, signal, previous);
    assert.deepEqual(await read(), ["New #4\n"]);

    const aside = path.join(repository.folder, "aside");
    for (const [command, gone] of [["--no-walk --stdin", previous], ["--format=%H%B", previous], [`--format=%H%at %an <%ae> --end-of-options ${previous}`, previous],
      [`--format=%H%at %an <%ae> --end-of-options ${previous}`, pushed]] as const) {
      const object = path.join(repository.folder, ".git", "objects", gone.slice(0, 2), gone.slice(2));
      runner.finishing = done => {
        if (done.includes(command) && !existsSync(aside))
          renameSync(object, aside);
      };
      assert.equal(await read(), null);
      runner.finishing = () => {};
      renameSync(aside, object);
    }

    assert.deepEqual(await read(), ["New #4\n"]);
    runner.truncating = "--format=%H%at";
    await assert.rejects(read(), failure(DesktopCode.Unavailable, FailureCode.Unavailable));
  });

  test("reads at most 100 pushed messages, and those of the default branch too", async () => {
    await repository.runGitAsync(["fast-import", "--quiet"], Array.from({ length: 101 }, (_, index) =>
      `commit refs/heads/many\ncommitter Kim <kim@example.invalid> ${1_800_000_000 + index} +0000\ndata ${`Change ${index}`.length}\nChange ${index}\n`).join(""));
    const pushed = (await repository.runGitAsync(["rev-parse", "many"])).trim();
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/many", pushed]);
    await repository.runGitAsync(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/many"]);

    const messages = await statuses.readPushedMessagesAsync(repository.folder, "origin", "many", pushed, signal);

    assert.deepEqual([messages?.length, messages?.[0]?.trim(), messages?.at(-1)?.trim()], [100, "Change 100", "Change 1"]);
  });

  test("leaves out the messages past what it reads at once", async () => {
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-F", "-"], "x".repeat(1024 * 1024));
    const pushed = await commitAsync("Last");

    assert.deepEqual(await statuses.readPushedMessagesAsync(repository.folder, "origin", "main", pushed, signal), ["Last\n"]);
  });

  test("leaves out the messages of commits another branch got while a cut read was checked", async () => {
    const other = path.join(repository.folder, ".git", "refs", "remotes", "origin", "other");
    await mkdir(path.dirname(other), { recursive: true });
    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-F", "-"], "x".repeat(1024 * 1024));
    const fetched = await commitAsync("On another branch too #7");
    const pushed = await commitAsync("Last");
    const read = (): Promise<readonly string[] | null> => statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", pushed, signal);
    assert.deepEqual(await read(), ["Last\n", "On another branch too #7\n"]);

    for (const [tip, messages] of [[fetched, ["Last\n"]], [pushed, []]] as const) {
      await repository.runGitAsync(["update-ref", "-d", "refs/remotes/origin/other"]);
      await mkdir(path.dirname(other), { recursive: true });
      runner.finishing = command => {
        if (command.includes("--format=%H"))
          writeFileSync(other, `${tip}\n`);
      };
      assert.deepEqual(await read(), messages);
    }
  });

  test("asks no host for a commit a partial clone doesn't hold", async () => {
    const host = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => host.disposeAsync());
    await host.runGitAsync(["commit", "--quiet", "--allow-empty", "-m", "On the host only #9"]);
    const missing = (await host.runGitAsync(["rev-parse", "HEAD"])).trim();
    const { asked } = await makePartialAsync(host);

    assert.equal(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", missing, signal), null);
    assert.equal(existsSync(asked), false);
    assert.equal((await repository.runGitAsync(["cat-file", "-t", missing])).trim(), "commit");
    assert.equal(existsSync(asked), true);
  });

  test("reads the pushed commit itself, not one that replaces it here nor a file of its name", async () => {
    const pushed = await commitAsync("Pushed #5");
    const other = await commitAsync("Never pushed #6");
    await repository.runGitAsync(["replace", pushed, other]);
    await repository.writeAsync(pushed, "a file");
    const start = (await repository.runGitAsync(["--no-replace-objects", "rev-parse", `${pushed}^`])).trim();
    await repository.runGitAsync(["update-ref", "refs/remotes/origin/main", start]);

    assert.deepEqual(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", pushed, signal), ["Pushed #5\n"]);
  });

  test("refuses a commit that isn't a full id, and a remote or a branch that isn't a plain name", async () => {
    const pushed = await commitAsync("Pushed #5");
    for (const [remote, branch, commit] of [["origin", "fix", "HEAD"], ["origin", "fix", pushed.slice(0, 12)], ["origin", "fix", `${pushed}^`], ["origin", "fix", "--all"],
      ["origin", "f*", pushed], ["origin", "fi?", pushed], ["origin", "[f]ix", pushed], ["origin", "", pushed], ["origin", "-fix", pushed], ["origin", "HEAD", pushed], ["*", "fix", pushed], ["", "fix", pushed]])
      await assert.rejects(statuses.readPushedMessagesAsync(repository.folder, String(remote), String(branch), String(commit), signal),
        failure(DesktopCode.InvalidParams, FailureCode.Refused));
    for (const remote of ["up", "origin"])
      assert.deepEqual(await statuses.readPushedMessagesAsync(repository.folder, remote, "f".repeat(250), pushed, signal), ["Pushed #5\n", "Start\n"]);
  });

  test("fails when another branch of a remote can't be read or git can't say whether it holds the commit, and asks no host", async () => {
    const pushed = await commitAsync("Pushed #5");
    const host = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => host.disposeAsync());
    const { asked } = await makePartialAsync(host);
    await mkdir(path.join(repository.folder, ".git", "refs", "remotes", "origin"), { recursive: true });
    await repository.writeAsync(".git/refs/remotes/origin/other", `${"e".repeat(40)}\n`);

    await repository.runGitAsync(["commit", "--quiet", "--allow-empty", "-F", "-"], "x".repeat(1024 * 1024));
    const long = await commitAsync("Last");
    for (const commit of [pushed, long])
      await assert.rejects(statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", commit, signal), failure(DesktopCode.Unavailable, FailureCode.Unavailable));
    assert.equal(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", "f".repeat(40), signal), null);
    runner.failing = "--no-walk --stdin";
    await assert.rejects(statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", "f".repeat(40), signal), failure(DesktopCode.Unavailable, FailureCode.Unavailable));
    assert.equal(existsSync(asked), false);
  });

  test("gives no messages of a commit the repository doesn't hold, and fails when git or the folder does", async () => {
    assert.equal(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", "f".repeat(40), signal), null);
    const start = (await repository.runGitAsync(["rev-parse", "HEAD"])).trim();
    for (const [commit, previous] of [[start, "e".repeat(40)], ["f".repeat(40), start]])
      assert.equal(await statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", String(commit), signal, previous), null);
    await assert.rejects(statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", start, signal, "HEAD"), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    await repository.writeAsync(".git/packed-refs", "broken\n");
    await assert.rejects(statuses.readPushedMessagesAsync(repository.folder, "origin", "fix", start, signal), failure(DesktopCode.Unavailable, FailureCode.Unavailable));
    await assert.rejects(statuses.readPushedMessagesAsync("relative", "origin", "fix", "f".repeat(40), signal), failure(DesktopCode.InvalidParams, FailureCode.Refused));
    await assert.rejects(statuses.readPushedMessagesAsync(repository.home, "origin", "fix", "f".repeat(40), signal), failure(DesktopCode.NotFound, FailureCode.NotRepository));
  });
});
