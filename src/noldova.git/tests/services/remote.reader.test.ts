/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "vitest";

import { FailureCode, type GitRemote, RemoteTransport, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { RemoteReader } from "../../src/services/remote.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("RemoteReader", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let reader: RemoteReader;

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
    reader = new RemoteReader(new ProgramRunner(supervisor.context));
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  // What a person is shown of a remote; its mark of the addresses has its own test.
  const partsOf = (remote: GitRemote | null): unknown => Object.isNull(remote) ? null : [remote.name, remote.host, remote.path, remote.transport];
  const configureAsync = async (...lines: readonly string[]): Promise<void> => {
    await appendFile(path.join(repository.gitFolder, "config"), lines.map(t => `${t}\n`).join(""));
  };

  test("takes a remote's first URL and skips a key without a value", async () => {
    await configureAsync('[remote "origin"]', "\turl = https://host/a/one", "\turl = https://host/a/two", '[remote "flag"]', "\turl", '[branch "main"]', "\tremote = origin");

    assert.deepEqual(partsOf(await reader.readAsync(repository.folder, "main")), ["origin", "host", "a/one", RemoteTransport.Https]);
  });

  test("reads the only remote for a detached HEAD, and a branch's own remote only for that branch", async () => {
    await configureAsync('[remote "origin"]', "\turl = https://host/a/b");
    assert.equal((await reader.readAsync(repository.folder, null))?.name, "origin");

    await configureAsync('[remote "fork"]', "\turl = https://host/c/d", '[branch "other"]', "\tremote = fork");
    assert.equal(await reader.readAsync(repository.folder, null), null);
    assert.equal(await reader.readAsync(repository.folder, "main"), null);
    assert.equal((await reader.readAsync(repository.folder, "other"))?.name, "fork");
  });

  test("finds a remote by its name, whatever remote the branch works with, and none for a name no remote has", async () => {
    await configureAsync('[remote "origin"]', "\turl = https://host/a/b", '[remote "upstream"]', "\turl = https://host/c/d", '[branch "main"]', "\tremote = upstream");

    assert.deepEqual(partsOf(await reader.readNamedAsync(repository.folder, "origin")), ["origin", "host", "a/b", RemoteTransport.Https]);
    assert.equal(await reader.readNamedAsync(repository.folder, "fork"), null);
    assert.equal(await reader.readNamedAsync(repository.folder, ""), null);
  });

  test("reads a named remote's user name, after git's insteadOf rewrites, and none for a remote without one, a name no remote has or no remote at all", async () => {
    const before = await reader.readNamedUserAsync(repository.folder, "origin");
    await configureAsync('[url "https://kim@github.com/"]', "	insteadOf = gh:", '[remote "origin"]', "	url = gh:owner/repo", '[remote "plain"]', "	url = https://host/a/b",
      '[remote "ssh"]', "	url = git@host:a/b");

    assert.deepEqual([before, await reader.readNamedUserAsync(repository.folder, "origin"), await reader.readNamedUserAsync(repository.folder, "plain"),
      await reader.readNamedUserAsync(repository.folder, "ssh"), await reader.readNamedUserAsync(repository.folder, "fork")], [null, "kim", null, null, null]);
  });

  test("reads a remote's URL with git's insteadOf rewrites applied, as git fetches from it", async () => {
    await configureAsync('[url "git@github.com:"]', "\tinsteadOf = gh:", '[remote "origin"]', "\turl = gh:owner/repo", '[branch "main"]', "\tremote = origin");
    const expected = ["origin", "github.com", "owner/repo", RemoteTransport.Ssh];

    assert.deepEqual(partsOf(await reader.readAsync(repository.folder, "main")), expected);
    assert.deepEqual(partsOf(await reader.readNamedAsync(repository.folder, "origin")), expected);
  });

  test("marks a remote's addresses with a hash that changes with its name, its address, a push address or a rewrite, and with no other setting", async () => {
    await configureAsync('[remote "origin"]', "\turl = https://person:hidden@host/a/one");
    const markAsync = async (): Promise<string> => (await reader.readAsync(repository.folder, "main"))?.location ?? "";
    const marks: string[] = [await markAsync()];
    await configureAsync('[remote "origin"]', "\tprune = true", "[user]", "\temail = person@example.com");
    const same: string = await markAsync();
    for (const change of [['[url "https://mirror/"]', "\tpushInsteadOf = https://host/"], ['[remote "origin"]', "\tpushurl = https://host/a/two"],
      ['[url "https://near/"]', "\tinsteadOf = https://person:hidden@host/"]]) {
      await configureAsync(...change);
      marks.push(await markAsync());
    }

    assert.equal(same, marks[0]);
    assert.equal(new Set(marks).size, 4);
    assert.ok(marks.every(t => /^[0-9a-f]{64}$/v.test(t)));
  });

  test("takes the branch's last remote value, the one git uses", async () => {
    await configureAsync('[remote "origin"]', "\turl = https://host/a/b", '[remote "fork"]', "\turl = https://host/c/d", '[branch "main"]', "\tremote = origin", "\tremote = fork");

    assert.equal((await reader.readAsync(repository.folder, "main"))?.name, "fork");
  });

  test("takes the configured URL when git remote get-url fails or its output was cut", async () => {
    await configureAsync('[url "git@github.com:"]', "\tinsteadOf = gh:", '[remote "origin"]', "\turl = gh:owner/repo");
    const runner = new ScriptedRunnerFixture(supervisor.context);
    const scripted = new RemoteReader(runner);
    const configured = ["origin", "gh", "owner/repo", RemoteTransport.Ssh];

    runner.failing = "get-url";
    assert.deepEqual(partsOf(await scripted.readAsync(repository.folder, "main")), configured);
    runner.failing = null;
    runner.truncating = "get-url";
    assert.deepEqual(partsOf(await scripted.readNamedAsync(repository.folder, "origin")), configured);
  });

  test("reads the addresses a fetch and a push go to with the mark the status has of them, none for a name no remote has, and fails when git doesn't answer", async () => {
    assert.equal(await reader.readAddressesAsync(repository.folder, "origin"), null);
    await configureAsync('[remote "origin"]', "\turl = https://host/a/one");
    const scripted = new ScriptedRunnerFixture(supervisor.context);
    const addressesOfAsync = async (): Promise<readonly unknown[]> => {
      const addresses = await reader.readAddressesAsync(repository.folder, "origin");
      return [addresses?.fetches.toString("utf8"), addresses?.pushes.toString("utf8"), addresses?.location === (await reader.readAsync(repository.folder, "main"))?.location];
    };
    const same = await addressesOfAsync();
    await configureAsync('[remote "origin"]', "\tpushurl = https://host/a/two");

    assert.deepEqual([same, await addressesOfAsync(), await reader.readAddressesAsync(repository.folder, "fork")],
      [["https://host/a/one\n", "https://host/a/one\n", true], ["https://host/a/one\n", "https://host/a/two\n", true], null]);
    scripted.failing = "get-url";
    await assert.rejects(new RemoteReader(scripted).readAddressesAsync(repository.folder, "origin"), { name: "GitFailedException", code: FailureCode.Unavailable });
    scripted.failing = null;
    scripted.truncating = "get-url";
    await assert.rejects(new RemoteReader(scripted).readAddressesAsync(repository.folder, "origin"), { name: "GitFailedException", code: FailureCode.Unavailable });
  });

  test("names no remote when no remote is set, and fails with git's output when the configuration was cut or git config failed otherwise", async () => {
    await repository.runGitAsync(["remote", "add", "origin", "https://host/a/b"]);
    const runner = new ScriptedRunnerFixture(supervisor.context);
    const scripted = new RemoteReader(runner);
    const failed = { name: "GitFailedException", code: FailureCode.Unavailable, command: "config", message: "git config failed; its output comes with the failure as untrusted text." };

    assert.deepEqual([(await reader.readAsync(repository.folder, "main"))?.name, (await reader.readNamedAsync(repository.folder, "origin"))?.name],
      ["origin", "origin"]);
    runner.truncating = "--get-regexp";
    await assert.rejects(scripted.readAsync(repository.folder, "main"), failed);
    await assert.rejects(scripted.readNamedAsync(repository.folder, "origin"), failed);
    await repository.runGitAsync(["remote", "remove", "origin"]);
    assert.deepEqual([await reader.readAsync(repository.folder, "main"), await reader.readNamedAsync(repository.folder, "origin")], [null, null]);
    await configureAsync("[broken");
    for (const readAsync of [(): Promise<unknown> => reader.readAsync(repository.folder, "main"), (): Promise<unknown> => reader.readNamedAsync(repository.folder, "origin")])
      await assert.rejects(readAsync(), (error: unknown) => {
        assert.ok(error instanceof GitFailedException);
        assert.deepEqual([error.code, error.command, error.message, error.output?.source], [failed.code, failed.command, failed.message, UntrustedSource.Repository]);
        assert.match(error.output?.text ?? "", /bad config line/v);
        return true;
      });
  });
});
