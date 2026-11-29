/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ClonePhase } from "@noldova/git.protocol";

import { CloneProgress } from "../../src/models/clone-progress.ts";
import { PublishedPercent } from "../fixtures/published-percent.fixture.ts";

class ProgressProbe {
  public readonly published: PublishedPercent[] = [];
  public now: number = 0;
  public readonly progress: CloneProgress = new CloneProgress((phase, percent) => this.published.push(new PublishedPercent(phase, percent)), () => this.now);
}

describe("CloneProgress", () => {
  test("publishes each phase git reports with its percent, from lines that end in a carriage return or a newline, across chunks", () => {
    const probe = new ProgressProbe();
    const { progress, published } = probe;

    progress.write(Buffer.from("Cloning into '/work/repo'...\nReceiving objects:  45% (450/1000), 1.2 MiB | 1 MiB/s\rReceiv"));
    probe.now = 200;
    progress.write(Buffer.from("ing objects: 100% (1000/1000), done.\nResolving deltas: 100% (12/12), done.\nUpdating files:  50% (2/4)\r"));

    assert.deepEqual(published, [new PublishedPercent(ClonePhase.Receiving, 45), new PublishedPercent(ClonePhase.Receiving, 100), new PublishedPercent(ClonePhase.Resolving, 100), new PublishedPercent(ClonePhase.CheckingOut, 50)]);
  });

  test("publishes a phase's percent at most every 100 milliseconds, but always its first, a new phase and 100, and never the same percent twice", () => {
    const probe = new ProgressProbe();
    const { progress, published } = probe;

    progress.write(Buffer.from("Receiving objects:  1%\rReceiving objects:  2%\r"));
    probe.now = 99;
    progress.write(Buffer.from("Receiving objects:  3%\r"));
    probe.now = 100;
    progress.write(Buffer.from("Receiving objects:  4%\rReceiving objects:  4%\r"));
    probe.now = 500;
    progress.write(Buffer.from("Receiving objects:  4%\rReceiving objects: 100%\rResolving deltas:   0%\r"));

    assert.deepEqual(published, [new PublishedPercent(ClonePhase.Receiving, 1), new PublishedPercent(ClonePhase.Receiving, 4), new PublishedPercent(ClonePhase.Receiving, 100), new PublishedPercent(ClonePhase.Resolving, 0)]);
  });

  test("keeps every other line as git's errors, the host's own progress lines too, and the line git hasn't ended yet", () => {
    const { progress, published } = new ProgressProbe();

    progress.write(Buffer.from("remote: Counting objects: 50% (5/10)\rfatal: repository 'https://host.example/a.git/' not found\nerror: par"));

    assert.deepEqual([published, progress.errors],
      [[], "remote: Counting objects: 50% (5/10)\nfatal: repository 'https://host.example/a.git/' not found\nerror: par"]);
  });

  test("keeps only the newest 64 KiB of errors, and reads a percent over 100 as 100", () => {
    const { progress, published } = new ProgressProbe();

    progress.write(Buffer.from(`${"x".repeat(70 * 1024)}\nlast\nReceiving objects: 101%\n`));

    assert.deepEqual([progress.errors.length, progress.errors.endsWith("x\nlast\n"), published], [64 * 1024, true, [new PublishedPercent(ClonePhase.Receiving, 100)]]);
  });
});
