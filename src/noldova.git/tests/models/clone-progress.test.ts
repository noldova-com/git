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

describe("CloneProgress", () => {
  const progressOf = (): { progress: CloneProgress; published: [ClonePhase, number][]; clock: { now: number } } => {
    const published: [ClonePhase, number][] = [];
    const clock = { now: 0 };
    return { progress: new CloneProgress((phase, percent) => published.push([phase, percent]), () => clock.now), published, clock };
  };

  test("publishes each phase git reports with its percent, from lines that end in a carriage return or a newline, across chunks", () => {
    const { progress, published, clock } = progressOf();

    progress.write(Buffer.from("Cloning into '/work/repo'...\nReceiving objects:  45% (450/1000), 1.2 MiB | 1 MiB/s\rReceiv"));
    clock.now = 200;
    progress.write(Buffer.from("ing objects: 100% (1000/1000), done.\nResolving deltas: 100% (12/12), done.\nUpdating files:  50% (2/4)\r"));

    assert.deepEqual(published, [[ClonePhase.Receiving, 45], [ClonePhase.Receiving, 100], [ClonePhase.Resolving, 100], [ClonePhase.CheckingOut, 50]]);
  });

  test("publishes a phase's percent at most every 100 milliseconds, but always its first, a new phase and 100, and never the same percent twice", () => {
    const { progress, published, clock } = progressOf();

    progress.write(Buffer.from("Receiving objects:  1%\rReceiving objects:  2%\r"));
    clock.now = 99;
    progress.write(Buffer.from("Receiving objects:  3%\r"));
    clock.now = 100;
    progress.write(Buffer.from("Receiving objects:  4%\rReceiving objects:  4%\r"));
    clock.now = 500;
    progress.write(Buffer.from("Receiving objects:  4%\rReceiving objects: 100%\rResolving deltas:   0%\r"));

    assert.deepEqual(published, [[ClonePhase.Receiving, 1], [ClonePhase.Receiving, 4], [ClonePhase.Receiving, 100], [ClonePhase.Resolving, 0]]);
  });

  test("keeps every other line as git's errors, the host's own progress lines too, and the line git hasn't ended yet", () => {
    const { progress, published } = progressOf();

    progress.write(Buffer.from("remote: Counting objects: 50% (5/10)\rfatal: repository 'https://host.example/a.git/' not found\nerror: par"));

    assert.deepEqual([published, progress.errors],
      [[], "remote: Counting objects: 50% (5/10)\nfatal: repository 'https://host.example/a.git/' not found\nerror: par"]);
  });

  test("keeps only the newest 64 KiB of errors, and reads a percent over 100 as 100", () => {
    const { progress, published } = progressOf();

    progress.write(Buffer.from(`${"x".repeat(70 * 1024)}\nlast\nReceiving objects: 101%\n`));

    assert.deepEqual([progress.errors.length, progress.errors.endsWith("x\nlast\n"), published], [64 * 1024, true, [[ClonePhase.Receiving, 100]]]);
  });
});
