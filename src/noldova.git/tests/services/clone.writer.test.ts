/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { lstat, mkdir, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

import "@noldova/context.core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, onTestFinished, test, vi } from "vitest";

import { ClonePhase, FailureCode, GitCode, GitNames, UntrustedSource } from "@noldova/git.protocol";

import { CredentialsNeededException } from "../../src/exceptions/credentials-needed.exception.ts";
import { FolderNotEmptyException } from "../../src/exceptions/folder-not-empty.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import type { GitFailureException } from "../../src/exceptions/git-failure.exception.ts";
import { GitTooOldException } from "../../src/exceptions/git-too-old.exception.ts";
import { HostKeyUnknownException } from "../../src/exceptions/host-key-unknown.exception.ts";
import { HostUnreachableException } from "../../src/exceptions/host-unreachable.exception.ts";
import { KeyRefusedException } from "../../src/exceptions/key-refused.exception.ts";
import { RepositoryNotFoundException } from "../../src/exceptions/repository-not-found.exception.ts";
import { UrlRefusedException } from "../../src/exceptions/url-refused.exception.ts";
import { CloneWriter } from "../../src/services/clone.writer.ts";
import { GitVersionReader } from "../../src/services/git-version.reader.ts";
import { CleanUps } from "../fixtures/clean-ups.fixture.ts";
import { DesktopFixture } from "../fixtures/desktop.fixture.ts";
import { RepositoryFixture } from "../fixtures/repository.fixture.ts";
import { PublishedPercent } from "../fixtures/published-percent.fixture.ts";
import { ScriptedRunnerFixture } from "../fixtures/scripted-runner.fixture.ts";

vi.mock(import("node:fs/promises"), { spy: true });

class FailureCase {
  public readonly errors: string;
  public readonly check: (error: unknown) => boolean;

  public constructor(errors: string, check: (error: unknown) => boolean) {
    this.errors = errors;
    this.check = check;
  }
}

class SentAddress {
  public readonly withUser: boolean;
  public readonly bare: boolean;
  public readonly holdsSecret: boolean;

  public constructor(withUser: boolean, bare: boolean, holdsSecret: boolean) {
    this.withUser = withUser;
    this.bare = bare;
    this.holdsSecret = holdsSecret;
  }
}

describe("CloneWriter", () => {
  let template: RepositoryFixture;
  let repository: RepositoryFixture;
  const cleanUps: CleanUps = new CleanUps();
  let supervisor: DesktopFixture;
  let runner: ScriptedRunnerFixture;
  let versions: GitVersionReader;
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
    versions = new GitVersionReader(runner);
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
    assert.ok(Object.isObject(address));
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
  const busy = (): Error => Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
  const logged = (): string[] => supervisor.context.log.callsOf("write").map(t => String(t[0]));
  const headAsync = async (folder: string): Promise<string> => (await repository.runGitAsync(["-C", folder, "rev-parse", "HEAD"])).trim();

  test("clones a repository by its file URL into a new folder, through only the transports it allows, publishing git's progress", async () => {
    const published: PublishedPercent[] = [];
    const writer = new CloneWriter(runner, supervisor.context.log, versions, pathToFileURL(repository.folder).href, copy, (phase, percent) => published.push(new PublishedPercent(phase, percent)));

    await writer.runAsync();

    assert.equal(await headAsync(copy), await headAsync(repository.folder));
    assert.deepEqual([writer.method, writer.folder], [GitNames.cloneMethod, path.resolve(copy)]);
    assert.ok(commands.some(t => t.startsWith(
      "-c protocol.allow=never -c protocol.https.allow=always -c protocol.http.allow=always -c protocol.ssh.allow=always -c protocol.file.allow=always clone --progress -- ")));
    assert.ok(published.some(t => t.phase === ClonePhase.Receiving));
  });

  test("clones a repository by its path into an empty folder that exists", async () => {
    await mkdir(copy);

    await new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync();

    assert.equal(await headAsync(copy), await headAsync(repository.folder));
  });

  test("refuses an option, a remote helper and a transport it doesn't allow before git runs", async () => {
    for (const url of ["-uecho", "--upload-pack=touch /tmp/x", "ext::sh -c touch% /tmp/x", "fd::17", "git://host.example/team/repo.git", "ftp://host.example/repo.git"])
      await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, url, copy, unheard).runAsync(), failure(UrlRefusedException, GitCode.UrlRefused));

    assert.deepEqual([commands.filter(t => t.includes(" clone ")), await isMissingAsync(copy)], [[], true]);
  });

  test("refuses a folder that holds anything, and a file in the folder's place, before git runs", async () => {
    await mkdir(copy);
    await writeFile(path.join(copy, "notes.txt"), "mine\n");
    const file = path.join(repository.root, "file");
    await writeFile(file, "mine\n");

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(FolderNotEmptyException, GitCode.FolderNotEmpty));
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, file, unheard).runAsync(), failure(FolderNotEmptyException, GitCode.FolderNotEmpty));

    assert.deepEqual([commands.filter(t => t.includes(" clone ")), await readdir(copy)], [[], ["notes.txt"]]);
  });

  test("refuses a link at the folder's place whose target is missing, before git runs, and leaves it", async () => {
    await symlink(path.join(repository.root, "missing"), copy, "junction");

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(FolderNotEmptyException, GitCode.FolderNotEmpty));

    assert.deepEqual([commands.filter(t => t.includes(" clone ")), (await lstat(copy)).isSymbolicLink()], [[], true]);
  });

  test("keeps the person's files in a folder that filled between its check and git's run, the folder it made or the empty one it was given", async () => {
    const given = path.join(repository.root, "given");
    await mkdir(given);
    runner.starting = command => {
      if (command.includes(" clone "))
        writeFileSync(path.join(command.endsWith(given) ? given : copy, "mine.txt"), "mine\n");
    };

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(FolderNotEmptyException, GitCode.FolderNotEmpty));
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, given, unheard).runAsync(), failure(FolderNotEmptyException, GitCode.FolderNotEmpty));

    assert.deepEqual([await readdir(copy), await readdir(given)], [["mine.txt"], ["mine.txt"]]);
  });

  test("passes on a failure to make the folder other than one already there, before git runs", async () => {
    const denied = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    vi.mocked(mkdir).mockResolvedValueOnce(undefined).mockRejectedValueOnce(denied);
    onTestFinished(() => {
      vi.mocked(mkdir).mockReset();
    });

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), (error: unknown) => error === denied);

    assert.deepEqual([commands.filter(t => t.includes(" clone ")), await isMissingAsync(copy)], [[], true]);
  });

  test("stops counting the folders to make at the root, when every folder reads as missing or as unreadable, and removes none it didn't make, scripted", async () => {
    const missing = Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
    const denied = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    runner.failing = "clone --progress";
    onTestFinished(() => {
      vi.mocked(lstat).mockReset();
    });

    vi.mocked(lstat).mockRejectedValue(missing);
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));
    vi.mocked(lstat).mockRejectedValue(denied);
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));

    assert.deepEqual([await isMissingAsync(copy), await isMissingAsync(repository.folder)], [true, false]);
  });

  test("makes again a leading folder that vanished between making it and making the folder, once, and passes on a second loss", async () => {
    const vanished = path.join(repository.root, "vanished", "repo");
    const gone = path.join(repository.root, "gone", "repo");
    const lost = async (): Promise<undefined> => {
      throw Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
    };
    vi.mocked(mkdir).mockResolvedValueOnce(undefined);
    onTestFinished(() => {
      vi.mocked(mkdir).mockReset();
    });

    await new CloneWriter(runner, supervisor.context.log, versions, repository.folder, vanished, unheard).runAsync();
    vi.mocked(mkdir).mockResolvedValueOnce(undefined).mockImplementationOnce(lost).mockResolvedValueOnce(undefined).mockImplementationOnce(lost);
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, gone, unheard).runAsync(), { code: "ENOENT" });

    assert.deepEqual([await headAsync(vanished), commands.filter(t => t.includes(" clone ") && t.endsWith(gone))], [await headAsync(repository.folder), []]);
  });

  test("removes the leading folders a failed clone made, from the deepest up, and keeps those that were there, scripted", async () => {
    const kept = path.join(repository.root, "kept");
    await mkdir(kept);
    runner.failing = "clone --progress";

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, path.join(kept, "new", "deeper", "repo"), unheard).runAsync(),
      failure(GitFailedException, null, FailureCode.Unavailable));

    assert.deepEqual(await readdir(kept), []);
  });

  test("keeps a leading folder it made once another clone's folder or the person's file came into it, removing only its own folder and the empty ones below, scripted", async () => {
    const made = path.join(repository.root, "new");
    runner.failing = "clone --progress";
    runner.starting = command => {
      if (!command.includes(" clone "))
        return;
      mkdirSync(path.join(made, "other"));
      writeFileSync(path.join(made, "mine.txt"), "mine\n");
    };

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, path.join(made, "deeper", "repo"), unheard).runAsync(),
      failure(GitFailedException, null, FailureCode.Unavailable));

    assert.deepEqual([(await readdir(made)).sort(), logged().filter(t => t.startsWith("Couldn't remove"))], [["mine.txt", "other"], []]);
  });

  test("passes on the clone's own failure or cancel when its cleanup still fails after retries, logging the folder it couldn't clean, scripted", async () => {
    const other = path.join(repository.root, "other");
    const reason = new Error("cancelled");
    runner.failing = "clone --progress";
    vi.mocked(rm).mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy());
    onTestFinished(() => {
      vi.mocked(rm).mockReset();
    });

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));
    runner.failing = null;
    runner.throwing = ["clone --progress", reason];
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, other, unheard).runAsync(), (error: unknown) => error === reason);

    assert.deepEqual(vi.mocked(rm).mock.calls, [
      [copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }], [other, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }]
    ]);
    assert.deepEqual(logged().filter(t => t.startsWith("Couldn't remove")), [
      `Couldn't remove what a failed or cancelled clone left in ${copy}: Error: EBUSY: resource busy or locked`,
      `Couldn't remove what a failed or cancelled clone left in ${other}: Error: EBUSY: resource busy or locked`
    ]);
  });

  test("tells a host it can't reach, removing the folder the clone made", async () => {
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, "http://127.0.0.1:1/team/repo.git", copy, unheard).runAsync(), (error: unknown): boolean => {
      assert.ok(failure(HostUnreachableException, GitCode.HostUnreachable)(error) && error instanceof HostUnreachableException);
      assert.deepEqual([error.output?.source, (error.output?.text ?? "").includes("127.0.0.1")], [UntrustedSource.Repository, true]);
      return true;
    });

    assert.ok(await isMissingAsync(copy));
  });

  test("tells a repository the host doesn't have, emptying again the empty folder it was given", async () => {
    const url = await serveAsync((_request, response) => response.writeHead(404).end());
    await mkdir(copy);

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, url, copy, unheard).runAsync(), failure(RepositoryNotFoundException, GitCode.RepositoryNotFound));

    assert.deepEqual(await readdir(copy), []);
  });

  test("tells a sign-in Git can't give without a terminal", async () => {
    const url = await serveAsync((_request, response) => response.writeHead(401, { "WWW-Authenticate": "Basic realm=\"repo\"" }).end());

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, url, copy, unheard).runAsync(), (error: unknown) =>
      failure(CredentialsNeededException, GitCode.CredentialsNeeded)(error) && error instanceof Error
      && error.message === "The remote asked for a name or password, and Git has no credential helper to answer it without a terminal. Set one up, such as Git Credential Manager.");
    assert.ok(await isMissingAsync(copy));
  });

  test("never gives git, or the repository it makes, a password or token typed into the address, and points to signing in to the host when the host asks", async () => {
    const authorizations: (string | undefined)[] = [];
    const url = await serveAsync((request, response) => {
      authorizations.push(request.headers.authorization);
      response.writeHead(401, { "WWW-Authenticate": "Basic realm=\"repo\"" }).end();
    });
    const typed = [url.replace("http://", "http://person:s3cret@"), url.replace("http://", "http://ghp_t0ken@"), ` \t${url.replace("http://", "http://person:s3cret@")} `];

    for (const address of typed)
      await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, address, copy, unheard).runAsync(), (error: unknown) =>
        failure(CredentialsNeededException, GitCode.CredentialsNeeded)(error) && error instanceof Error
        && error.message === "Clone doesn't use or keep a password or token typed into the address, and the host asked Git to sign in. Sign in to the host through a Git credential helper, such as Git Credential Manager, then clone again.");

    const clones = commands.filter(t => t.includes(" clone "));
    assert.deepEqual([
      clones.map(t => new SentAddress(t.includes(` -- ${url.replace("http://", "http://person@")} `), t.includes(` -- ${url} `), t.includes("s3cret") || t.includes("t0ken"))),
      authorizations.filter(t => t !== undefined && /s3cret|t0ken/v.test(Buffer.from(t.replace(/^Basic /v, ""), "base64").toString("utf8"))),
      await isMissingAsync(copy)
    ], [[new SentAddress(true, false, false), new SentAddress(false, true, false), new SentAddress(true, false, false)], [], true]);
  });

  test("refuses to clone on a git CVE-2024-32004 affects before it makes a folder or runs the clone, saying which git to install, and clones on its fixed release", async () => {
    runner.answering = ["version", "git version 2.39.3.windows.1\n"];

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), (error: unknown) =>
      failure(GitTooOldException, GitCode.GitTooOld)(error) && error instanceof GitTooOldException && error.gitVersion === "2.39.3.windows.1"
      && error.message === "Git 2.39.3.windows.1 can run code from a repository it clones (CVE-2024-32004), so Clone doesn't run it. Install Git 2.45.1 or later, then clone again.");
    assert.deepEqual([commands.filter(t => t.includes(" clone ")), await isMissingAsync(copy)], [[], true]);

    runner.answering = ["version", "git version 2.39.4.windows.1\n"];
    await new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync();
    assert.deepEqual([await headAsync(copy), commands.filter(t => t === "version").length], [await headAsync(repository.folder), 2]);
  });

  test("tells an unknown host key, a refused SSH key, a folder that filled meanwhile and any other failure from git's own output, scripted", async () => {
    runner.failing = "clone --progress";
    runner.failingCode = 128;
    const cases: readonly FailureCase[] = [
      new FailureCase("Host key verification failed.\n", failure(HostKeyUnknownException, GitCode.HostKeyUnknown)),
      new FailureCase("git@host.example: Permission denied (publickey).\n", failure(KeyRefusedException, GitCode.KeyRefused)),
      new FailureCase("fatal: destination path '/work/copy' already exists and is not an empty directory.\n", failure(FolderNotEmptyException, GitCode.FolderNotEmpty)),
      new FailureCase("fatal: the remote end hung up unexpectedly\n", failure(GitFailedException, null, FailureCode.Unavailable))
    ];

    for (const { errors, check } of cases) {
      runner.failingErrors = errors;
      await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, "ssh://git@host.example/team/repo.git", copy, unheard).runAsync(), check);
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

    const cloning = new CloneWriter(runner, supervisor.context.log, versions, url, copy, unheard).runAsync(cancel.signal);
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

    const cloning = new CloneWriter(runner, supervisor.context.log, versions, url, copy, unheard).runAsync(cancel.signal);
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
      if (!command.includes(" clone "))
        return;
      const folder = command.endsWith(given) ? given : copy;
      mkdirSync(path.join(folder, ".git", "objects"), { recursive: true });
      writeFileSync(path.join(folder, "half.txt"), "half\n");
    };

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));
    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, given, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));

    assert.deepEqual([await isMissingAsync(copy), await readdir(given)], [true, []]);
  });

  test("passes the failure on when the empty folder it was given is gone by the time it cleans up, scripted", async () => {
    await mkdir(copy);
    runner.failing = "clone --progress";
    runner.starting = command => {
      if (command.includes(" clone "))
        rmSync(copy, { recursive: true });
    };

    await assert.rejects(new CloneWriter(runner, supervisor.context.log, versions, repository.folder, copy, unheard).runAsync(), failure(GitFailedException, null, FailureCode.Unavailable));
    assert.ok(await isMissingAsync(copy));
  });
});
