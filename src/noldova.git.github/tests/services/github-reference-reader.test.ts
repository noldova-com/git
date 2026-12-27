/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { HostItem, HostReference, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubReferenceReader } from "../../src/services/github-reference-reader.ts";

class FakeReads {
  public readonly asked: HostReference[] = [];

  public readReferenceAsync(reference: HostReference): Promise<HostItem | null> {
    this.asked.push(reference);
    return Promise.resolve(new HostItem(reference, ReferenceKind.Issue, ReferenceState.Open, "Found a bug", "https://github.com/octocat/hello-world/issues/7",
      null, 1, null, 0, null));
  }
}

class FakeAccounts {
  public readonly restored: Promise<void>;
  public readonly hosts: string[];
  public isRestoring: boolean = false;

  public constructor(hosts: string[], restored: Promise<void> = Promise.resolve()) {
    this.hosts = hosts;
    this.restored = restored;
  }

  public signedInOn(host: string): readonly SignedInAccount[] {
    return this.hosts.includes(host) ? [new SignedInAccount(1, "octocat", "gho_token")] : [];
  }
}

const signal: AbortSignal = new AbortController().signal;

describe("GitHubReferenceReader", () => {
  it("reads an issue on github.com and on a signed-in server, and reads nothing for another path or host", async () => {
    const reads = new FakeReads();
    const reader = new GitHubReferenceReader(reads, new FakeAccounts(["github.com", "github.example.com"]));

    const item = await reader.readAsync("GitHub.com", "octocat/hello-world", 7, signal);
    await reader.readAsync("github.example.com", "octocat/hello-world", 8, signal);
    const others = [await reader.readAsync("github.com", "octocat", 7, signal), await reader.readAsync("gitlab.com", "octocat/hello-world", 7, signal)];

    assert.equal(item?.title, "Found a bug");
    assert.deepEqual(reads.asked, [new HostReference("git-github", "octocat", "hello-world", 7),
      new HostReference("git-github", "octocat", "hello-world", 8, undefined, "github.example.com")]);
    assert.deepEqual(others, [null, null]);
  });

  it("waits for the kept sign-in before it reads, and says so rather than answer null when the keyring doesn't answer", async () => {
    const reads = new FakeReads();
    const restored = Promise.withResolvers<void>();
    const late = new FakeAccounts([], restored.promise);
    const silent = new FakeAccounts([], new Promise<void>(() => undefined));
    silent.isRestoring = true;

    const reading = new GitHubReferenceReader(reads, late).readAsync("github.com", "octocat/hello-world", 7, signal);
    late.hosts.push("github.com");
    restored.resolve();
    const item = await reading;
    const failure: unknown = await new GitHubReferenceReader(reads, silent, 1).readAsync("github.com", "octocat/hello-world", 7, signal)
      .then(() => null, (error: unknown) => error);

    assert.equal(item?.title, "Found a bug");
    assert.ok(failure instanceof MethodFailureException);
    assert.equal(failure.message, "The GitHub sign-in can't be read yet, because the system's keyring hasn't answered. Try again once it has.");
    assert.equal(reads.asked.length, 1);
  });

  it("asks nothing for a call withdrawn before it starts", async () => {
    const reads = new FakeReads();
    const stopped = new Error("Stopped.");

    const failure: unknown = await new GitHubReferenceReader(reads, new FakeAccounts(["github.com"]))
      .readAsync("github.com", "octocat/hello-world", 7, AbortSignal.abort(stopped)).then(() => null, (error: unknown) => error);

    assert.deepEqual([failure, reads.asked], [stopped, []]);
  });
});
