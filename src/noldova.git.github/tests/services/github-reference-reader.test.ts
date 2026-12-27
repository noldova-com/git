/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { DeviceCode, HostItem, HostReference, HostSignIn, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import type { GitHubRepository } from "../../src/models/github-repository.ts";
import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubReferenceReader } from "../../src/services/github-reference-reader.ts";

const restoringReason: string = "The GitHub sign-in can't be read yet, because the system's keyring hasn't answered. Try again once it has.";

class FakeReads {
  public readonly asked: HostReference[] = [];
  public readonly repositories: string[] = [];
  public isMissing: boolean = false;
  public isShown: boolean = true;
  public read: () => void = () => undefined;

  public readReferenceAsync(reference: HostReference): Promise<HostItem | null> {
    this.asked.push(reference);
    this.read();
    return Promise.resolve(this.isMissing ? null : new HostItem(reference, ReferenceKind.Issue, ReferenceState.Open, "Found a bug",
      "https://github.com/octocat/hello-world/issues/7", null, 1, null, 0, null));
  }

  public canReadRepositoryAsync(repository: GitHubRepository): Promise<boolean> {
    this.repositories.push(`${repository.host} ${repository.repositoryPath}`);
    this.read();
    return Promise.resolve(this.isShown);
  }
}

class FakeSignIn {
  public current: HostSignIn = HostSignIn.signedOut();
  public keptUnreadable: boolean = false;
}

class FakeAccounts {
  public readonly restored: Promise<void>;
  public readonly hosts: string[];
  public readonly first: FakeSignIn = new FakeSignIn();

  public constructor(hosts: string[], restored: Promise<void> = Promise.resolve()) {
    this.hosts = hosts;
    this.restored = restored;
  }

  public signedInOn(host: string): readonly SignedInAccount[] {
    return this.hosts.includes(host) ? [new SignedInAccount(1, "octocat", "gho_token")] : [];
  }
}

const signal: AbortSignal = new AbortController().signal;

async function failureOf(reading: Promise<HostItem | boolean | null>): Promise<string> {
  const failure: unknown = await reading.then(t => String(t), (error: unknown) => error);
  assert.ok(failure instanceof MethodFailureException, String(failure));
  return `${failure.failure.code}: ${failure.failure.message}`;
}

describe("GitHubReferenceReader", () => {
  it("reads an issue on github.com and on a signed-in server, and answers null only when GitHub has none", async () => {
    const reads = new FakeReads();
    const reader = new GitHubReferenceReader(reads, new FakeAccounts(["github.com", "github.example.com"]));

    const item = await reader.readAsync("GitHub.com", "octocat/hello-world", 7, signal);
    await reader.readAsync("github.example.com", "octocat/hello-world", 8, signal);
    reads.isMissing = true;
    const missing = await reader.readAsync("github.com", "octocat/hello-world", 9, signal);

    assert.equal(item?.title, "Found a bug");
    assert.equal(missing, null);
    assert.deepEqual(reads.asked, [new HostReference("git-github", "octocat", "hello-world", 7),
      new HostReference("git-github", "octocat", "hello-world", 8, undefined, "github.example.com"), new HostReference("git-github", "octocat", "hello-world", 9)]);
  });

  it("says why it can't read, without asking GitHub, for a path that is no owner and name and for a host nobody is signed in to", async () => {
    const reads = new FakeReads();
    const accounts = new FakeAccounts([]);
    const reader = new GitHubReferenceReader(reads, accounts);

    const path = await failureOf(reader.readAsync("github.com", "octocat", 7, signal));
    const server = await failureOf(reader.readAsync("github.example.com", "octocat/hello-world", 7, signal));
    const signedOut = await failureOf(reader.readAsync("github.com", "octocat/hello-world", 7, signal));
    accounts.first.keptUnreadable = true;
    const unreadable = await failureOf(reader.readAsync("github.com", "octocat/hello-world", 7, signal));
    accounts.first.current = HostSignIn.waiting(new DeviceCode("WDJB-MJHT", "https://github.com/login/device", 1));
    const waiting = await failureOf(reader.readAsync("github.com", "octocat/hello-world", 7, signal));

    assert.deepEqual([path, server, signedOut, unreadable, waiting], [
      `${FailureCode.InvalidParams}: Name the repository by its owner and name.`,
      `${FailureCode.Unauthorized}: Nobody is signed in to that GitHub Enterprise server; sign in to it in Settings, GitHub.`,
      `${FailureCode.Unauthorized}: Sign in to GitHub in Settings, GitHub.`,
      `${FailureCode.Unauthorized}: The GitHub sign-in kept on this computer couldn't be read; sign in again in Settings, GitHub.`,
      `${FailureCode.Unauthorized}: The sign-in to GitHub isn't finished yet: enter its code at GitHub, or sign in again in Settings, GitHub.`
    ]);
    assert.deepEqual(reads.asked, []);
  });

  it("says why rather than call an issue missing when the account is signed out while it reads", async () => {
    const reads = new FakeReads();
    const accounts = new FakeAccounts(["github.com"]);
    reads.isMissing = true;
    reads.read = () => accounts.hosts.splice(0);

    assert.equal(await failureOf(new GitHubReferenceReader(reads, accounts).readAsync("github.com", "octocat/hello-world", 7, signal)),
      `${FailureCode.Unauthorized}: Sign in to GitHub in Settings, GitHub.`);
  });

  it("says whether GitHub shows a repository, on github.com and on a signed-in server", async () => {
    const reads = new FakeReads();
    const reader = new GitHubReferenceReader(reads, new FakeAccounts(["github.com", "github.example.com"]));

    const shown = await reader.canReadAsync("GitHub.com", "octocat/hello-world", signal);
    reads.isShown = false;
    const hidden = await reader.canReadAsync("github.example.com", "octocat/private", signal);

    assert.deepEqual([shown, hidden], [true, false]);
    assert.deepEqual([reads.repositories, reads.asked], [["github.com octocat/hello-world", "github.example.com octocat/private"], []]);
  });

  it("says why rather than call a repository unreadable for a path that is no owner and name, signed out, and while the keyring hasn't answered", async () => {
    const reads = new FakeReads();
    reads.isShown = false;
    const accounts = new FakeAccounts(["github.com"]);
    const reader = new GitHubReferenceReader(reads, accounts);

    const path = await failureOf(reader.canReadAsync("github.com", "octocat", signal));
    const waiting = await failureOf(new GitHubReferenceReader(reads, new FakeAccounts(["github.com"], new Promise<void>(() => undefined)), 1)
      .canReadAsync("github.com", "octocat/private", signal));
    reads.read = () => accounts.hosts.splice(0);
    const signedOut = await failureOf(reader.canReadAsync("github.com", "octocat/hello-world", signal));

    assert.deepEqual([path, waiting, signedOut], [`${FailureCode.InvalidParams}: Name the repository by its owner and name.`,
      `${FailureCode.Unavailable}: ${restoringReason}`, `${FailureCode.Unauthorized}: Sign in to GitHub in Settings, GitHub.`]);
  });

  it("waits for the kept sign-in before it reads", async () => {
    const reads = new FakeReads();
    const restored = Promise.withResolvers<void>();
    const accounts = new FakeAccounts([], restored.promise);

    const reading = new GitHubReferenceReader(reads, accounts).readAsync("github.com", "octocat/hello-world", 7, signal);
    accounts.hosts.push("github.com");
    restored.resolve();

    assert.equal((await reading)?.title, "Found a bug");
  });

  it("never calls an issue missing while the keyring hasn't answered for every account, and answers one the first account reads", async () => {
    const reads = new FakeReads();
    const reader = new GitHubReferenceReader(reads, new FakeAccounts(["github.com"], new Promise<void>(() => undefined)), 1);

    const found = await reader.readAsync("github.com", "octocat/hello-world", 7, signal);
    reads.isMissing = true;
    const second = await failureOf(reader.readAsync("github.com", "octocat/private", 7, signal));
    const server = await failureOf(reader.readAsync("github.example.com", "octocat/hello-world", 7, signal));

    assert.equal(found?.title, "Found a bug");
    assert.deepEqual([second, server], [`${FailureCode.Unavailable}: ${restoringReason}`, `${FailureCode.Unavailable}: ${restoringReason}`]);
    assert.equal(reads.asked.length, 2);
  });

  it("asks nothing for a call withdrawn before it starts", async () => {
    const reads = new FakeReads();
    const stopped = new Error("Stopped.");

    const failure: unknown = await new GitHubReferenceReader(reads, new FakeAccounts(["github.com"]))
      .readAsync("github.com", "octocat/hello-world", 7, AbortSignal.abort(stopped)).then(() => null, (error: unknown) => error);

    assert.deepEqual([failure, reads.asked], [stopped, []]);
  });
});
