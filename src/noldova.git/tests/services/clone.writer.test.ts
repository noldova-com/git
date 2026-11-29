/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, afterEach, beforeAll, beforeEach, describe, onTestFinished, test } from "vitest";

import { ClonePhase, FailureCode, GitCode, GitNames, UntrustedSource } from "@noldova/git.protocol";

import { CredentialsNeededException } from "../../src/exceptions/credentials-needed.exception.ts";
import { FolderNotEmptyException } from "../../src/exceptions/folder-not-empty.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import type { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { HostKeyUnknownException } from "../../src/exceptions/host-key-unknown.exception.ts";
import { HostUnreachableException } from "../../src/exceptions/host-unreachable.exception.ts";
import { KeyRefusedException } from "../../src/exceptions/key-refused.exception.ts";
import { RepositoryNotFoundException } from "../../src/exceptions/repository-not-found.exception.ts";
import { UrlRefusedException } from "../../src/exceptions/url-refused.exception.ts";
import { CloneWriter } from "../../src/services/clone.writer.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

describe("CloneWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let commands: string[];
  let copy: string;

  beforeAll(async () => {
    template = await RepositoryFixture.createAsync();
  });

  afterAll(async () => {
    await template.disposeAsync();
  });

  beforeEach(async () => {
    repository = await RepositoryFixture.createAsync(template);
    cleanUps.add(() => repository.disposeAsync());
    supervisor = await DesktopFixture.createAsync(repository.supervisorEnvironment());
    cleanUps.add(() => supervisor.disposeAsync());
    runner = new ScriptedRunnerFixture(supervisor.context);
    commands = [];
    runner.starting = command => commands.push(command);
    copy = path.join(repository.root, "copy");
  });

  afterEach(async () => {
    await cleanUps.runAsync();
  });

  const serveAsync = async (answer: (request: IncomingMessage, response: ServerResponse) => void): Promise<string> => {
    const server = createServer(answer);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => new Promise<void>(resolve => {
      server.closeAllConnections();
      server.close(() => resolve());
    }));
    const address = server.address();
    assert.ok(address !== null && typeof address === "object");
    return `http://127.0.0.1:${String(address.port)}/team/repo.git`;
  };
  const failure = (type: abstract new (...args: never[]) => GitFailureException, gitCode: GitCode | null, code: FailureCode = FailureCode.Git): ((error: unknown) => boolean) =>
    (error: unknown): boolean => {
      assert.ok(error instanceof type);
      assert.deepEqual([error.code, error.gitCode], [code, gitCode]);
      return true;
    };
  const unheard = (): void => undefined;
  const isMissingAsync = async (folder: string): Promise<boolean> => await stat(folder).then(() => false, () => true);
  const headAsync = async (folder: string): Promise<string> => (await repository.runGitAsync(["-C", folder, "rev-parse", "HEAD"])).trim();

  test("clones a repository by its file URL into a new folder, through only the transports it allows, publishing git's progress", async () => {
    const published: [ClonePhase, number][] = [];
    const writer = new CloneWriter(runner, pathToFileURL(repository.folder).href, copy, (phase, percent) => published.push([phase, percent]));

    await writer.runAsync();

    assert.equal(await headAsync(copy), await headAsync(repository.folder));
    assert.deepEqual([writer.method, writer.folder], [GitNames.cloneMethod, path.resolve(copy)]);
    assert.ok(commands.some(t => t.startsWith(
      "-c protocol.allow=never -c protocol.https.allow=always -c protocol.http.allow=always -c protocol.ssh.allow=always -c protocol.file.allow=always clone --progress -- ")));
    assert.ok(published.some(([phase]) => phase === ClonePhase.Receiving));
  });

  test("clones a repository by its path into an empty folder that exists", async () => {
    await mkdir(copy);

    await new CloneWriter(runner, repository.folder, copy, unheard).runAsync();

    assert.equal(await headAsync(copy), await headAsync(repository.folder));
  });

  test("refuses an option, a remote helper and a transport it doesn't allow before git runs", async () => {
    for (const url of ["-uecho", "--upload-pack=touch /tmp/x", "ext::sh -c touch% /tmp/x", "fd::17", "git://host.example/team/repo.git", "ftp://host.example/repo.git"])
      await assert.rejects(new CloneWriter(runner, url, copy, unheard).runAsync(), failure(UrlRefusedException, GitCode.UrlRefused));

    assert.deepEqual([commands.filter(t => t.includes(" clone ")), await isMissingAsync(copy)], [[], true]);
  });

  test("refuses a folder that holds anything, and a file in the folder's place, before git runs", async () => {
    await mkdir(copy);
    await writeFile(path.join(copy, "notes.txt"), "mine\n");
    const file = path.join(repository.root, "file");
    await writeFile(file, "mine\n");

    await assert.rejects(new CloneWriter(runner, repository.folder, copy, unheard).runAsync(), failure(FolderNotEmptyException, GitCode.FolderNotEmpty));
    await assert.rejects(new CloneWriter(runner, repository.folder, file, unheard).runAsync(), failure(FolderNotEmptyException, GitCode.FolderNotEmpty));

    assert.deepEqual([commands.filter(t => t.includes(" clone ")), await readdir(copy)], [[], ["notes.txt"]]);
  });

  test("tells a host it can't reach, removing the folder the clone made", async () => {
    await assert.rejects(new CloneWriter(runner, "http://127.0.0.1:1/team/repo.git", copy, unheard).runAsync(), (error: unknown): boolean => {
      assert.ok(failure(HostUnreachableException, GitCode.HostUnreachable)(error) && error instanceof HostUnreachableException);
      assert.deepEqual([error.output?.source, (error.output?.text ?? "").includes("127.0.0.1")], [UntrustedSource.Repository, true]);
      return true;
    });

    assert.ok(await isMissingAsync(copy));
  });

  test("tells a repository the host doesn't have, emptying again the empty folder it was given", async () => {
    const url = await serveAsync((_request, response) => response.writeHead(404).end());
    await mkdir(copy);

    await assert.rejects(new CloneWriter(runner, url, copy, unheard).runAsync(), failure(RepositoryNotFoundException, GitCode.RepositoryNotFound));

    assert.deepEqual(await readdir(copy), []);
  });

  test("tells a sign-in Git can't give without a terminal", async () => {
    const url = await serveAsync((_request, response) => response.writeHead(401, { "WWW-Authenticate": "Basic realm=\"repo\"" }).end());

    await assert.rejects(new CloneWriter(runner, url, copy, unheard).runAsync(), failure(CredentialsNeededException, GitCode.CredentialsNeeded));
    assert.ok(await isMissingAsync(copy));
  });

  test("tells an unknown host key, a refused SSH key, a folder that filled meanwhile and any other failure from git's own output, scripted", async () => {
    runner.failing = "clone --progress";
    runner.failingCode = 128;
    const cases: readonly [string, (error: unknown) => boolean][] = [
      ["Host key verification failed.\n", failure(HostKeyUnknownException, GitCode.HostKeyUnknown)],
      ["git@host.example: Permission denied (publickey).\n", failure(KeyRefusedException, GitCode.KeyRefused)],
      ["fatal: destination path '/work/copy' already exists and is not an empty directory.\n", failure(FolderNotEmptyException, GitCode.FolderNotEmpty)],
      ["fatal: the remote end hung up unexpectedly\n", failure(GitFailedException, null, FailureCode.Unavailable)]
    ];

    for (const [errors, check] of cases) {
      runner.failingErrors = errors;
      await assert.rejects(new CloneWriter(runner, "ssh://git@host.example/team/repo.git", copy, unheard).runAsync(), check);
    }
  });

  test("stops git when the call is cancelled, removing what the clone made and passing the cancel on", async () => {
    let asked: () => void = () => undefined;
    const arrived = new Promise<void>(resolve => {
      asked = resolve;
    });
    const url = await serveAsync(() => asked());
    const cancel = new AbortController();
    const reason = new Error("cancelled");

    const cloning = new CloneWriter(runner, url, copy, unheard).runAsync(cancel.signal);
    await arrived;
    cancel.abort(reason);

    await assert.rejects(cloning, (error: unknown) => error === reason);
    assert.ok(await isMissingAsync(copy));
  });

  test("stops git when the call is cancelled, emptying again the empty folder it was given of what git left in it", async () => {
    let asked: () => void = () => undefined;
    const arrived = new Promise<void>(resolve => {
      asked = resolve;
    });
    const url = await serveAsync(() => asked());
    const cancel = new AbortController();
    const reason = new Error("cancelled");
    await mkdir(copy);

    const cloning = new CloneWriter(runner, url, copy, unheard).runAsync(cancel.signal);
    await arrived;
    const left = await readdir(copy);
    cancel.abort(reason);

    await assert.rejects(cloning, (error: unknown) => error === reason);
    assert.deepEqual([left.length > 0, await readdir(copy)], [true, []]);
  });

  test("removes what a failed clone left, the folder it made or what it left in the empty folder it was given, scripted", async () => {
    const given = path.join(repository.root, "given");
    await mkdir(given);
    runner.failing = "clone --progress";
    runner.starting = command => {
      const folder = command.endsWith(given) ? given : copy;
      mkdirSync(path.join(folder, ".git", "objects"), { recursive: true });
      writeFileSync(path.join(folder, "half.txt"), "half\n");
    };

    await assert.rejects(new CloneWriter(runner, repository.folder, copy, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));
    await assert.rejects(new CloneWriter(runner, repository.folder, given, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));

    assert.deepEqual([await isMissingAsync(copy), await readdir(given)], [true, []]);
  });

  test("passes the failure on when the empty folder it was given is gone by the time it cleans up, scripted", async () => {
    await mkdir(copy);
    runner.failing = "clone --progress";
    runner.starting = () => rmSync(copy, { recursive: true });

    await assert.rejects(new CloneWriter(runner, repository.folder, copy, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));
    assert.ok(await isMissingAsync(copy));
  });
});
