/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { access, mkdir, writeFile } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import path from "node:path";
import timers from "node:timers";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, onTestFinished, test, vi } from "vitest";

import { ProcessStartFailedException } from "@noldova/desktop.runtime";
import { FailureCode, GitCode } from "@noldova/git.protocol";

import { Access } from "../../src/enums/access.ts";
import { GhMissingException } from "../../src/exceptions/gh-missing.exception.ts";
import { GitMissingException } from "../../src/exceptions/git-missing.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import { ProgramTimedOutException } from "../../src/exceptions/program-timed-out.exception.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { CommandLog } from "../../src/services/command-log.ts";
import { FailedRuns } from "../../src/services/failed-runs.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeGhFixture } from "../fixtures/fake-gh.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

interface IClock {
  expire: () => void;
}

describe("ProgramRunner", () => {
  const limits = new ProgramLimits(1024 * 1024, 30_000);
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ProgramRunner;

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
    await FakeGhFixture.createAsync(repository.programs);
    supervisor = DesktopFixture.createOn(storage, repository.supervisorEnvironment([repository.programs, process.env["PATH"] ?? ""].join(path.delimiter)));
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ProgramRunner(supervisor.context);
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const write = (gitArguments: GitArguments, gitFolder: string = repository.gitFolder): ProgramRun =>
    ProgramRun.writeGit(gitArguments, repository.folder, gitFolder, repository.gitFolder, limits);

  const mockClock = (): IClock => {
    const clock: IClock = { expire: (): void => undefined };
    const original = timers.setTimeout;
    const timer = vi.spyOn(timers, "setTimeout").mockImplementation((...values: Parameters<typeof timers.setTimeout>) => {
      const [handler, delay] = values;
      if (delay === limits.milliseconds && Object.isFunction(handler))
        clock.expire = () => handler();
      return original(...values);
    });
    onTestFinished(() => timer.mockRestore());
    return clock;
  };

  test("a git read passes --no-optional-locks and the request's environment", async () => {
    const result = await runner.runAsync(ProgramRun.readGit(new GitArguments(["rev-parse", "--is-inside-work-tree"]), repository.folder, limits));

    assert.equal(result.output.toString(), "true\n");
    assert.equal(result.exit.code, 0);
    assert.equal(result.isTruncated, false);
    const [request] = supervisor.requests;
    assert.equal(request?.program, "git");
    assert.deepEqual(request?.arguments, ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--no-optional-locks", "rev-parse", "--is-inside-work-tree"]);
    assert.equal(request?.environment["GIT_TERMINAL_PROMPT"], "0");
    assert.equal(request?.inherit.includes("GH_CONFIG_DIR"), true);
  });

  test("adds the platform's settings to each git run, unless the working folder's configuration sets core.fscache to false, reading it once per folder", async () => {
    const fileCache: readonly string[] = ["-c", "core.fscache=true"];
    const check: readonly string[] = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--no-optional-locks", "config", "--type=bool", "--get", "core.fscache"];
    const read = (folder: string): ProgramRun => ProgramRun.readGit(new GitArguments(["rev-parse", "--is-inside-work-tree"]), folder, limits);
    const argumentsOf = (): readonly (readonly string[])[] => supervisor.requests.map(t => [t.program, ...t.arguments]);
    const set = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => set.disposeAsync());
    await set.runGitAsync(["config", "core.fscache", "true"]);
    const off = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => off.disposeAsync());
    await off.runGitAsync(["config", "core.fscache", "false"]);
    const settled = new ProgramRunner(supervisor.context, null, fileCache);

    await settled.runAsync(read(repository.folder));
    await settled.runAsync(read(repository.folder));
    await settled.runAsync(read(set.folder));
    await settled.runAsync(read(off.folder));
    await settled.runAsync(ProgramRun.runGh(Access.Read, ["print"], repository.folder, limits));
    await new ProgramRunner(supervisor.context).runAsync(read(repository.folder));

    const cached: readonly string[] = ["git", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--no-optional-locks", ...fileCache, "rev-parse", "--is-inside-work-tree"];
    const plain: readonly string[] = ["git", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--no-optional-locks", "rev-parse", "--is-inside-work-tree"];
    assert.deepEqual(argumentsOf(), [["git", ...check], cached, cached, ["git", ...check], cached, ["git", ...check], plain, ["gh", "print"], plain]);
  });

  test("keeps the platform's settings when it can't read the working folder's configuration, and reads it again on the next run", async () => {
    const fileCache: readonly string[] = ["-c", "core.fscache=true"];
    const check: readonly string[] = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--no-optional-locks", "config", "--type=bool", "--get", "core.fscache"];
    const read = (folder: string): ProgramRun => ProgramRun.readGit(new GitArguments(["rev-parse", "--is-inside-work-tree"]), folder, limits);
    let refused = 1;
    const context = {
      startProcessAsync: (request: Parameters<typeof supervisor.context.startProcessAsync>[0]) =>
        request.arguments.includes("core.fscache") && refused-- > 0 ? Promise.reject(new Error("No process.")) : supervisor.context.startProcessAsync(request)
    };
    await repository.runGitAsync(["config", "core.fscache", "false"]);
    const odd = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => odd.disposeAsync());
    await odd.runGitAsync(["config", "core.fscache", "maybe"]);
    const reading = new ProgramRunner(context, null, fileCache);

    const first = await reading.runAsync(read(repository.folder));
    await reading.runAsync(read(repository.folder));
    await reading.runAsync(read(repository.folder));
    await reading.runAsync(read(odd.folder));
    await reading.runAsync(read(odd.folder));

    const kept: readonly string[] = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--no-optional-locks", ...fileCache, "rev-parse", "--is-inside-work-tree"];
    const plain: readonly string[] = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--no-optional-locks", "rev-parse", "--is-inside-work-tree"];
    assert.equal(first.output.toString(), "true\n");
    assert.deepEqual(supervisor.requests.map(t => t.arguments), [kept, check, plain, plain, check, kept, check, kept]);
  });

  test("a read gets its input on standard input, and a program that never reads it still finishes", async () => {
    const hash = await runner.runAsync(ProgramRun.readGit(new GitArguments(["hash-object", "--stdin"]), repository.folder, limits).withInput(Buffer.from("abc")));
    const unread = await runner.runAsync(ProgramRun.readGit(new GitArguments(["rev-parse", "--is-inside-work-tree"]), repository.folder, limits)
      .withInput(Buffer.alloc(8 * 1024 * 1024, 120)));

    assert.deepEqual([hash.output.toString(), hash.exit.code], ["f2ba8f84ab5c1bce84a7b441cb1959cfc7093b7f\n", 0]);
    assert.deepEqual([unread.output.toString(), unread.exit.code], ["true\n", 0]);
  });

  test("a run with no input writes nothing to standard input, so a git that ends before it is read leaves no broken pipe in Desktop's log", async () => {
    const runs = await Promise.all(Array.from({ length: 40 }, () => runner.runAsync(ProgramRun.readGit(new GitArguments(["--version"]), repository.folder, limits))));

    assert.deepEqual([...new Set(runs.map(t => t.exit.code))], [0]);
    assert.deepEqual(supervisor.diagnostics.filter(t => t.includes("EPIPE")), []);
  });

  test("a git write turns fsmonitor off before its arguments, and a gh run passes its arguments unchanged", async () => {
    await repository.writeAsync("b.txt", "b\n");

    const staged = await runner.runAsync(write(new GitArguments(["add"]).withPaths(["b.txt"])));
    const printed = await runner.runAsync(ProgramRun.runGh(Access.Read, ["print"], repository.folder, limits));

    assert.equal(staged.exit.code, 0);
    assert.equal(printed.output.toString(), "printed\n");
    assert.deepEqual(supervisor.requests.map(t => [t.program, ...t.arguments]), [["git", "-c", "core.fsmonitor=false", "add", "--", ":(literal)b.txt"], ["gh", "print"]]);
    assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-only"]), "b.txt\n");
  });

  test("writes to one repository run one at a time, in the order they were asked for, whatever form names its git folder", async () => {
    await repository.writeAsync("b.txt", "b\n");
    await repository.writeAsync("c.txt", "c\n");
    const otherForm = `${repository.gitFolder.toUpperCase()}${path.sep}`;

    await Promise.all([
      runner.runAsync(write(new GitArguments(["add"]).withPaths(["b.txt"]))),
      runner.runAsync(ProgramRun.writeGit(new GitArguments(["add"]).withPaths(["c.txt"]), repository.folder, repository.gitFolder, otherForm, limits))
    ]);

    assert.deepEqual(supervisor.events, [
      "start -c core.fsmonitor=false add -- :(literal)b.txt",
      "exit -c core.fsmonitor=false add -- :(literal)b.txt",
      "start -c core.fsmonitor=false add -- :(literal)c.txt",
      "exit -c core.fsmonitor=false add -- :(literal)c.txt"
    ]);
  });

  test("a write makes its own last comparison once it has its turn, and starts nothing when that fails", async () => {
    const order: string[] = [];
    await repository.writeAsync("a.txt", "changed\n");
    await repository.writeAsync("b.txt", "b\n");
    const first = runner.runAsync(write(new GitArguments(["add"]).withPaths(["a.txt"])).comparing(async () => {
      order.push((await repository.readIndexAsync()).join());
    }));
    const second = runner.runAsync(write(new GitArguments(["add"]).withPaths(["b.txt"])).comparing(async () => {
      order.push((await repository.readIndexAsync()).join());
      throw new Error("It changed.");
    }));

    await first;
    await assert.rejects(second, { message: "It changed." });

    const index = (await repository.readIndexAsync()).join();
    assert.deepEqual([order.length, order[1] === index, order[0] !== index, index.includes("b.txt")], [2, true, true, false]);
  });

  test("a write reads the platform's settings before its last comparison, also when that read fails", async () => {
    const order: string[] = [];
    await repository.writeAsync("a.txt", "changed\n");
    const reading = new ProgramRunner({
      startProcessAsync: request => {
        const isCheck = request.arguments.includes("--get");
        order.push(isCheck ? "settings" : "git");
        return isCheck ? Promise.reject(new Error("No process.")) : supervisor.context.startProcessAsync(request);
      }
    }, null, ["-c", "core.fscache=true"]);

    await reading.runAsync(write(new GitArguments(["add"]).withPaths(["a.txt"])).comparing(() => Promise.resolve(void order.push("comparison"))));

    assert.deepEqual(order, ["settings", "comparison", "git"]);
  });

  test("a run takes its own settings from the environment, out of its arguments", async () => {
    const run = ProgramRun.readGit(new GitArguments(["config", "--get", "sample.key"]), repository.folder, limits)
      .withVariables({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "sample.key", GIT_CONFIG_VALUE_0: "hidden" });

    assert.equal((await runner.runAsync(run)).output.toString("utf8").trim(), "hidden");
    assert.ok(!(supervisor.requests.at(-1)?.arguments ?? []).some(t => t.includes("hidden")));
  });

  test("a write that fails on a held index.lock reports it and leaves the lock", async () => {
    const lock = path.join(repository.gitFolder, "index.lock");
    await writeFile(lock, "");
    await repository.writeAsync("b.txt", "b\n");

    await assert.rejects(runner.runAsync(write(new GitArguments(["add"]).withPaths(["b.txt"]))), (error: unknown) =>
      error instanceof IndexLockedException && error.code === FailureCode.Git && error.gitCode === GitCode.IndexLocked);
    await access(lock);
  });

  test("a write that fails for another reason while index.lock is held returns its exit", async () => {
    await writeFile(path.join(repository.gitFolder, "index.lock"), "");
    await repository.writeAsync("a.txt", "changed\n");

    const result = await runner.runAsync(write(new GitArguments(["diff", "--quiet"])));

    assert.equal(result.exit.code, 1);
  });

  test("a write that fails as fatal for another reason while index.lock is held returns its exit and errors", async () => {
    await writeFile(path.join(repository.gitFolder, "index.lock"), "");

    const result = await runner.runAsync(write(new GitArguments(["rev-parse", "--verify", "missing"])));

    assert.equal(result.exit.code, 128);
    assert.match(result.errors.toString(), /^fatal: Needed a single revision/v);
    await access(path.join(repository.gitFolder, "index.lock"));
  });

  test("a write that fails without index.lock returns its exit and errors", async () => {
    const result = await runner.runAsync(write(new GitArguments(["add"]).withPaths(["missing.txt"])));

    assert.equal(result.exit.code, 128);
    assert.match(result.errors.toString(), /missing\.txt/v);
  });

  test("output over the limit is cut at the limit, and the program is stopped", async () => {
    await repository.writeAsync("big.txt", Buffer.alloc(2 * 1024 * 1024, "x"));
    await repository.runGitAsync(["add", "big.txt"]);
    const show = new GitArguments(["cat-file", "blob"]).withRevisions([":big.txt"]);

    const result = await runner.runAsync(ProgramRun.readGit(show, repository.folder, new ProgramLimits(1024 * 1024, 30_000)));

    assert.equal(result.isTruncated, true);
    assert.equal(result.output.length, 1024 * 1024);
    assert.deepEqual(supervisor.events, ["start -c core.fsmonitor=false -c log.showSignature=false --no-optional-locks cat-file blob --end-of-options :big.txt", "exit -c core.fsmonitor=false -c log.showSignature=false --no-optional-locks cat-file blob --end-of-options :big.txt"]);
  });

  test("output a listener watches is kept up to the limit and never stops the program, which writes it all to the listener", async () => {
    await repository.writeAsync("big.txt", Buffer.alloc(2 * 1024 * 1024, "x"));
    await repository.runGitAsync(["add", "big.txt"]);
    const show = new GitArguments(["cat-file", "blob"]).withRevisions([":big.txt"]);
    const chunks: Buffer[] = [];

    const result = await runner.runAsync(ProgramRun.readGit(show, repository.folder, new ProgramLimits(1024 * 1024, 30_000)).watchingOutput(t => chunks.push(t)));

    assert.equal(result.exit.code, 0);
    assert.equal(result.isTruncated, true);
    assert.equal(result.output.length, 1024 * 1024);
    assert.equal(Buffer.concat(chunks).length, 2 * 1024 * 1024);
  });

  test("output exactly at the limit is whole", async () => {
    const result = await runner.runAsync(ProgramRun.runGh(Access.Read, ["print"], repository.folder, new ProgramLimits("printed\n".length, 30_000)));

    assert.equal(result.isTruncated, false);
    assert.equal(result.output.toString(), "printed\n");
  });

  test("hands each chunk of errors to the run's listener as it arrives, the same bytes it keeps", async () => {
    const chunks: Buffer[] = [];

    const result = await runner.runAsync(ProgramRun.newGit(new GitArguments(["rev-parse", "--verify", "missing"]), repository.folder, limits, t => chunks.push(t)));

    assert.equal(result.exit.code, 128);
    assert.ok(result.errors.length > 0);
    assert.deepEqual(Buffer.concat(chunks), result.errors);
  });

  test("errors are drained to their end and kept in whole lines up to 64 KiB", async () => {
    const result = await runner.runAsync(ProgramRun.runGh(Access.Read, ["errors", "200000"], repository.folder, limits));

    assert.equal(result.exit.code, 0);
    assert.equal(result.errors.toString(), "… (cut)\n");
    assert.equal(result.isTruncated, false);
  });

  test("a git or gh that can't be found fails as missing, with the base's cause", async () => {
    const empty = path.join(repository.root, "empty");
    await mkdir(empty);
    const emptyPath = DesktopFixture.createOn(storage, repository.supervisorEnvironment(empty));
    onTestFinished(() => emptyPath.disposeAsync());
    const missing = new ProgramRunner(emptyPath.context);

    await assert.rejects(missing.runAsync(ProgramRun.readGit(new GitArguments(["status"]), repository.folder, limits)), (error: unknown) =>
      error instanceof GitMissingException && error.code === FailureCode.Git && error.gitCode === GitCode.GitMissing && error.program === "git" && error.cause instanceof Error);
    await assert.rejects(missing.runAsync(ProgramRun.runGh(Access.Read, ["print"], repository.folder, limits)), (error: unknown) =>
      error instanceof GhMissingException && error.gitCode === GitCode.GhMissing && error.message === "gh isn't found or can't be started.");
  });

  test("a git that is found but can't start in a removed folder fails with Desktop's start failure, never as missing", async () => {
    const deleted = path.join(repository.root, "deleted");

    await assert.rejects(runner.runAsync(ProgramRun.readGit(new GitArguments(["status"]), deleted, limits)), (error: unknown) =>
      error instanceof ProcessStartFailedException && error.cause instanceof Error);
  });

  test("a run past its time limit is stopped and fails as timed out", async () => {
    const clock = mockClock();
    const started = supervisor.waitForStartAsync();

    const running = runner.runAsync(ProgramRun.runGh(Access.Read, ["hang"], repository.folder, limits));
    await started;
    clock.expire();

    await assert.rejects(running, (error: unknown) =>
      error instanceof ProgramTimedOutException && error.code === FailureCode.TimedOut && Object.isNull(error.gitCode) && error.milliseconds === 30_000 && error.message === "gh did not finish within 30000 ms, so it was stopped.");
    assert.deepEqual(supervisor.events, ["start hang", "exit hang"]);
  });

  test("an aborted run is stopped and fails with the signal's reason", async () => {
    const controller = new AbortController();
    const reason = new Error("The person cancelled.");
    const started = supervisor.waitForStartAsync();

    const running = runner.runAsync(ProgramRun.runGh(Access.Read, ["hang"], repository.folder, limits, controller.signal));
    await started;
    controller.abort(reason);

    await assert.rejects(running, reason);
    assert.deepEqual(supervisor.events, ["start hang", "exit hang"]);
  });

  test("an aborted run fails with the signal's reason once its program exits, though a process it started still holds its output", async () => {
    const controller = new AbortController();
    const reason = new Error("The person cancelled.");
    const sockets: Socket[] = [];
    const connected = Promise.withResolvers<void>();
    const server = createServer(socket => {
      sockets.push(socket.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code !== "ECONNRESET")
          throw error;
      }));
      if (sockets.length === 2)
        connected.resolve();
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(Object.isObject(address));
    const port = String(address.port);

    try {
      const running = runner.runAsync(ProgramRun.runGh(Access.Read, ["escape", port], repository.folder, limits, controller.signal));
      await connected.promise;
      controller.abort(reason);

      await assert.rejects(running, reason);
      assert.deepEqual(supervisor.events, [`start escape ${port}`, `exit escape ${port}`]);
    } finally {
      for (const socket of sockets)
        socket.destroy();
      server.close();
    }
  });

  test("a signal aborted before the start fails with its reason and starts nothing", async () => {
    const reason = new Error("Already cancelled.");

    await assert.rejects(runner.runAsync(ProgramRun.readGit(new GitArguments(["status"]), repository.folder, limits, AbortSignal.abort(reason))), reason);
    assert.deepEqual(supervisor.events, []);
  });

  test("notes each run that ends with an error for the work it is part of, a write with its id in the log", async () => {
    const logged = new ProgramRunner(supervisor.context, new CommandLog(undefined, "r"));
    const add = write(new GitArguments(["add"]).withPaths(["missing.txt"]));

    await FailedRuns.runAsync(async runs => {
      await logged.runAsync(ProgramRun.readGit(new GitArguments(["status"]), repository.folder, limits));
      const read = await logged.runAsync(ProgramRun.readGit(new GitArguments(["cat-file", "-e", "missing"]), repository.folder, limits));
      assert.equal(runs.find(read.errors.toString())?.isRead, true);
      const result = await logged.runAsync(add);
      const failed = runs.find(result.errors.toString());
      assert.ok(!Object.isNull(failed));
      assert.deepEqual([failed.run, failed.exitCode, runs.idOf(failed)], [add, 128, "r-1"]);
    });
  });

  test("with a command log, it logs each git write with its exit code, or none when it didn't run to its end, and leaves out reads and unlogged writes", async () => {
    const commands = new CommandLog();
    const logged = new ProgramRunner(supervisor.context, commands);
    await repository.writeAsync("b.txt", "b\n");

    await logged.runAsync(write(new GitArguments(["add"]).withPaths(["b.txt"])));
    await logged.runAsync(write(new GitArguments(["switch", "missing"])));
    await logged.runAsync(write(new GitArguments(["write-tree"])).unlogged());
    await logged.runAsync(ProgramRun.readGit(new GitArguments(["status"]), repository.folder, limits));
    const reason = new Error("Already cancelled.");
    await assert.rejects(logged.runAsync(ProgramRun.writeGit(new GitArguments(["gc"]), repository.folder, repository.gitFolder, repository.gitFolder, limits,
      AbortSignal.abort(reason))), reason);

    assert.deepEqual(commands.read(repository.gitFolder).commands.map(t => [t.line, t.exitCode]), [
      ["git add -- :(literal)b.txt", 0], ["git switch missing", 128], ["git gc", null]
    ]);
  });
});
