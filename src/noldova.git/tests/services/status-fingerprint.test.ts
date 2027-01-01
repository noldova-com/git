/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, test } from "vitest";

import { FileState, GitRemote, RemoteTransport, StatusEntry } from "@noldova/git.protocol";

import { ParsedStatus } from "../../src/models/parsed-status.ts";
import { StatusFingerprint } from "../../src/services/status-fingerprint.ts";
import { StatusMarks } from "../../src/services/status-marks.ts";

describe("StatusFingerprint", () => {
  let folder: string;
  let gitFolder: string;
  const statusOf = (file: string, truncated: boolean = false): ParsedStatus =>
    new ParsedStatus("main", null, null, [new StatusEntry(file, undefined, null, undefined, FileState.Unmodified, FileState.Modified, null, null, null, null)], truncated);

  const fingerprintAsync = async (output: Buffer, status: ParsedStatus, heads: Buffer): Promise<string> =>
    await StatusFingerprint.readAsync(gitFolder, output, status, await StatusMarks.readAsync(folder, status.entries), heads);

  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "status-fingerprint-"));
    gitFolder = path.join(folder, ".git");
    await mkdir(gitFolder);
    await writeFile(path.join(folder, "a.txt"), "a\n");
  });

  afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  test("tells a changed file from a missing one, and reads a missing index or file as missing", async () => {
    const present = await fingerprintAsync(Buffer.alloc(0), statusOf("a.txt"), Buffer.alloc(0));
    const missing = await fingerprintAsync(Buffer.alloc(0), statusOf("gone.txt"), Buffer.alloc(0));

    assert.match(present, /^[0-9a-f]{64}$/v);
    assert.notEqual(present, missing);
    assert.equal(await fingerprintAsync(Buffer.alloc(0), statusOf("gone.txt"), Buffer.alloc(0)), missing);
    assert.notEqual(await fingerprintAsync(Buffer.alloc(0), statusOf("gone.txt"), Buffer.from("0")), missing);
  });

  test("moves with git's output, a cut status, the index and a changed file's size", async () => {
    const readAsync = (output: string, truncated: boolean = false): Promise<string> => fingerprintAsync(Buffer.from(output), statusOf("a.txt", truncated), Buffer.alloc(0));
    const seen = [await readAsync(""), await readAsync("1 .M"), await readAsync("", true)];
    await writeFile(path.join(gitFolder, "index"), "index");
    seen.push(await readAsync(""));
    await writeFile(path.join(folder, "a.txt"), "a longer\n");
    seen.push(await readAsync(""));

    assert.equal(new Set(seen).size, 5);
    assert.equal(await readAsync(""), seen[4]);
  });

  test("moves with the files, the repository, the remote's addresses, the upstream's commit and the operation in progress, and with nothing else of the remote", () => {
    const remoteAt = (location: string | null, host: string = "host.example"): GitRemote => new GitRemote("origin", host, "team/repo", RemoteTransport.Ssh, undefined, location);
    const of = (files: string, repository: string, remote: GitRemote | null, upstreamId: string | null = "u1", operation: string = "none"): string =>
      StatusFingerprint.of(files, repository, remote, upstreamId, operation);
    const first = of("files", "r1", remoteAt("4f2a"));

    assert.match(first, /^[0-9a-f]{64}$/v);
    assert.equal(of("files", "r1", remoteAt("4f2a", "other.example")), first);
    assert.equal(new Set([first, of("more", "r1", remoteAt("4f2a")), of("files", "r2", remoteAt("4f2a")), of("files", "r1", remoteAt("9c1e")), of("files", "r1", null),
      of("files", "r1", remoteAt("4f2a"), "u2"), of("files", "r1", remoteAt("4f2a"), null), of("files", "r1", remoteAt("4f2a"), "u1", "merge")]).size, 8);
  });

  test("fails on a file it can't stat for a reason other than its absence, rather than reading it as missing", async () => {
    await assert.rejects(fingerprintAsync(Buffer.alloc(0), statusOf(`bad${String.fromCharCode(0)}name`), Buffer.alloc(0)), { code: "ERR_INVALID_ARG_VALUE" });
  });
});
