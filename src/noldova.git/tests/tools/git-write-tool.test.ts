/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { ModuleStoppingException, PermissionDecision, ToolFailure, ToolFailureCode, ToolResult, ToolRisk, type ToolSession } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import type { JsonObject } from "@noldova/git.protocol";

import { RuntimePart } from "../../src/api/index.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopStorage } from "../fixtures/desktop-storage.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { FakeAnswerer } from "../fixtures/fake-answerer.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";

describe("GitWriteTool", () => {
  let template: RepositoryFixture;
  let storage: DesktopStorage;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let part: RuntimePart;
  let answerer: FakeAnswerer;
  let session: ToolSession;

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
    supervisor.context.settings.answer("read", () => null);
    part = new RuntimePart();
    await part.activateAsync(supervisor.context);
    cleanUps.add(() => part.deactivateAsync());
    answerer = new FakeAnswerer();
    supervisor.permissions.registerAnswerer("app", answerer, new FakeModuleLog());
    session = supervisor.registry.openSession("chat-1", { "git.folder": repository.folder });
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const callAsync = (name: string, input: JsonObject): Promise<ToolResult | ToolFailure> => session.callAsync(name, input);

  for (const tool of ["git_stage", "git_unstage"])
    it(`refuses a name more than one file or folder is shown as before ${tool} sends anything, however it is spelled, and takes one that names a single file`, async () => {
      for (const name of ["a\\377", "a\\376", "d\\377/x", "d\\376/y", "one\\377"])
        await repository.stageQuotedAsync(name, "odd\n");
      const indexAsync = async (): Promise<string> => await repository.runGitAsync(["-c", "core.quotePath=true", "ls-files", "--stage"]);
      const before = await indexAsync();

      for (const paths of [["a\ufffd", "a\ufffd"], ["./a\ufffd"], ["one\ufffd", "d\ufffd//"]]) {
        const refused = await callAsync(tool, { paths });
        assert.ok(refused instanceof ToolFailure, paths.join());
        assert.equal(refused.code, ToolFailureCode.Refused, paths.join());
      }
      const kept = await indexAsync();
      const taken = await callAsync(tool, { paths: ["./one\ufffd"] });

      assert.equal(kept, before);
      assert.ok(taken instanceof ToolResult, taken instanceof ToolFailure ? `${taken.code} ${taken.message}` : "");
      assert.equal((await indexAsync()).includes("one"), false);
      assert.deepEqual(answerer.requests, []);
    });

  for (const [tool, isStaged, alone] of [["git_stage", false, "a.txt/new.txt"], ["git_unstage", true, "a.txt"]] as const)
    it(`refuses with ${tool} ${alone}, which needs the other one's place, while a file and a folder replaced each other, and then takes both`, async () => {
      await rm(path.join(repository.folder, "a.txt"));
      await mkdir(path.join(repository.folder, "a.txt"));
      await repository.writeAsync("a.txt/new.txt", "new\n");
      if (isStaged)
        await repository.runGitAsync(["add", "--all"]);
      const indexAsync = async (): Promise<string> => await repository.runGitAsync(["ls-files", "--stage"]);
      const before = await indexAsync();

      const refused = await callAsync(tool, { paths: [alone] });
      const kept = await indexAsync();
      const taken = await callAsync(tool, { paths: ["a.txt", "a.txt/new.txt"] });

      assert.ok(refused instanceof ToolFailure, "a ToolFailure");
      assert.equal(refused.code, ToolFailureCode.Refused);
      assert.equal(kept, before);
      assert.ok(taken instanceof ToolResult, taken instanceof ToolFailure ? `${taken.code} ${taken.message}` : "");
      assert.equal((await indexAsync()).includes("a.txt/new.txt"), !isStaged);
    });

  it("refuses with git_stage an ignored file at a path the index lost or a staged rename left, with a file it could stage, and changes no index entry", async () => {
    await repository.writeAsync("local.txt", "local\n");
    await repository.runGitAsync(["add", "local.txt"]);
    await repository.runGitAsync(["commit", "--quiet", "--message", "Local"]);
    await repository.runGitAsync(["rm", "--cached", "--quiet", "local.txt"]);
    await repository.runGitAsync(["mv", "a.txt", "moved.txt"]);
    await repository.writeAsync("a.txt", "in the old place\n");
    await repository.writeAsync(".gitignore", "a.txt\nlocal.txt\n");
    const before = await repository.readIndexAsync();

    const refused = [await callAsync("git_stage", { paths: [".gitignore", "local.txt"] }), await callAsync("git_stage", { paths: [".gitignore", "a.txt"] })];

    assert.deepEqual(refused.map(t => t instanceof ToolFailure ? t.code : null), [ToolFailureCode.Refused, ToolFailureCode.Refused]);
    assert.deepEqual(await repository.readIndexAsync(), before);
  });

  it("refuses with git_unstage a text that two old names, or an old name and a staged file, are shown as, in every spelling, and changes no index entry", async () => {
    for (const [name, text] of [["a\\377", "one"], ["a\ufffd", "two"], ["d\\377/e", "three"]] as const)
      await repository.stageQuotedAsync(name, `The whole text of file ${text}.\n`);
    await repository.runGitAsync(["commit", "--quiet", "--message", "Names"]);
    await repository.runGitAsync(["read-tree", "--empty"]);
    for (const [name, text] of [["b", "one"], ["c", "two"], ["f", "three"], ["d\ufffd/e", "four"]] as const)
      await repository.stageQuotedAsync(name, `The whole text of file ${text}.\n`);
    const before = await repository.readIndexAsync();

    for (const shared of ["a\ufffd", "./a\ufffd", "d\ufffd/e", "d\ufffd//e", "d\ufffd"]) {
      const refused = await callAsync("git_unstage", { paths: [shared] });
      assert.ok(refused instanceof ToolFailure, shared);
      assert.equal(refused.code, ToolFailureCode.Refused, shared);
    }

    assert.deepEqual(await repository.readIndexAsync(), before);
    assert.equal(before.length, 4);
  });

  for (const [moment, isLate] of [["came after the status", true], ["is missing in the status", false]] as const)
    it(`refuses with git_unstage, before anything is sent, a file whose place one takes that ${moment}, and changes no index entry`, async () => {
      await mkdir(path.join(repository.folder, "g"));
      await repository.writeAsync("g/a", "one\n");
      await repository.runGitAsync(["add", "g/a"]);
      await repository.runGitAsync(["commit", "--quiet", "--message", "A folder"]);
      await repository.runGitAsync(["rm", "--quiet", "g/a"]);
      const placeAsync = async (): Promise<void> => await repository.stageQuotedAsync("g", "another\n");
      if (!isLate)
        await placeAsync();
      const processes = supervisor.createContext();
      const seen: string[] = [];
      supervisor.context.answer("startProcessAsync", async request => {
        const command = ["status", "diff-index", "update-index"].find(t => request.arguments.includes(t));
        if (isLate && command === "diff-index")
          await placeAsync();
        seen.push(command ?? "");
        return await processes.startProcessAsync(command === "status" && !isLate ? { ...request, arguments: [...request.arguments, "--", "g/a"] } : request);
      });

      const refused = await callAsync("git_unstage", { paths: ["g/a"] });

      assert.ok(refused instanceof ToolFailure, "a ToolFailure");
      assert.equal(refused.code, ToolFailureCode.Refused);
      assert.deepEqual([seen.includes("diff-index"), seen.includes("update-index")], [true, false]);
      assert.deepEqual((await repository.readIndexAsync()).map(t => t.split("\t")[1]), ["a.txt", "g"]);
    });

  it("answers a write that ran as done, telling the agent to read the status, when the status after it can't be read", async () => {
    await repository.writeAsync("c.txt", "new\n");
    const hook = path.join(repository.gitFolder, "hooks", "post-index-change");
    await writeFile(hook, "#!/bin/sh\nprintf 'broken' > \"$(git rev-parse --git-dir)/HEAD\"\n");
    await chmod(hook, 0o755);
    answerer.answerNext(PermissionDecision.AllowedOnce);

    const outcome = await callAsync("git_stage", { paths: ["c.txt"] });

    assert.ok(outcome instanceof ToolResult, outcome instanceof ToolFailure ? `${outcome.code} ${outcome.message}` : "");
    assert.deepEqual(outcome.content.map(t => [t.origin, t.isUntrusted]), [["git:repository", true]]);
    assert.match(outcome.content[0]?.value ?? "", /^The write is done, but the status after it couldn't be read, so read it with git_status before acting on it: /v);
    assert.deepEqual(answerer.requests.map(t => [t.action, t.risk]), [["git.stage", ToolRisk.Low]]);
  });

  it("fails a write's outcome as uncertain, never as done, when Noldova Desktop can't start the status read after it, and leaves a bug there to Desktop's own uncertain failure", async () => {
    await repository.writeAsync("c.txt", "new\n");
    await repository.writeAsync("d.txt", "new\n");
    const processes = supervisor.createContext();
    let failure: Error = new ModuleStoppingException("git", "git");
    let isWritten = false;
    supervisor.context.answer("startProcessAsync", request => {
      if (isWritten && request.arguments.includes("status"))
        return Promise.reject(failure);
      isWritten ||= request.arguments.includes("update-index");
      return processes.startProcessAsync(request);
    });
    answerer.answerNext(PermissionDecision.AllowedOnce, PermissionDecision.AllowedOnce);

    const stopping = await callAsync("git_stage", { paths: ["c.txt"] });
    isWritten = false;
    failure = new TypeError("A bug in the status read.");
    const bug = await callAsync("git_stage", { paths: ["d.txt"] });

    assert.ok(stopping instanceof ToolFailure && bug instanceof ToolFailure, "two ToolFailures");
    assert.deepEqual([stopping.code, stopping.moduleCode], [ToolFailureCode.OutcomeUncertain, "git.outcomeUnknown"]);
    assert.deepEqual([bug.code, bug.moduleCode], [ToolFailureCode.OutcomeUncertain, "git.internal"]);
    assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-only"]), "c.txt\nd.txt\n");
  });

  it("tells the agent a write cancelled after it finished is done and recorded, with the status read after it, in Desktop's uncertain failure", async () => {
    await repository.writeAsync("c.txt", "new\n");
    const processes = supervisor.createContext();
    const cancel = new AbortController();
    let isWritten = false;
    supervisor.context.answer("startProcessAsync", request => {
      if (isWritten && request.arguments.includes("status"))
        cancel.abort();
      isWritten ||= request.arguments.includes("update-index");
      return processes.startProcessAsync(request);
    });
    answerer.answerNext(PermissionDecision.AllowedOnce);

    const outcome = await session.callAsync("git_stage", { paths: ["c.txt"] }, { signal: cancel.signal });

    assert.ok(outcome instanceof ToolFailure, "a ToolFailure");
    assert.deepEqual([outcome.code, outcome.moduleCode, outcome.message], [ToolFailureCode.OutcomeUncertain, "git.writeDone",
      "The call was cancelled while the write ran: what it wrote is done and recorded in the journal, a stage stopping between its batches of 2,500 files, and the status after it follows."]);
    assert.deepEqual(outcome.content.map(t => [t.origin, t.isUntrusted]), [["git:repository", true]]);
    assert.match(outcome.content[0]?.value ?? "", /"c\.txt"/v);
    assert.equal(await repository.runGitAsync(["diff", "--cached", "--name-only"]), "c.txt\n");
  });
});
