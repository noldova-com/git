/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { GitSeenRepository } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitWriteTarget } from "../../../src/app/models/git-write-target.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitWriteTarget", () => {
  const status = GitFixtures.status();
  const target: GitWriteTarget = new GitWriteTarget("/work/alpha", status);

  it("is there only with a folder and its status, whose fingerprint its write is based on", () => {
    expect([GitWriteTarget.of(null, status), GitWriteTarget.of("/work/alpha", null), GitWriteTarget.of("/work/alpha", status)]).toEqual([null, null, target]);
    expect(target.basedOn).toBe("f1");
  });

  it("writes with itself and the answer its ask gave, and nothing once the ask is cancelled", async () => {
    const seen: unknown[] = [];
    const write = async (asked: GitWriteTarget, answer: string): Promise<void> => {
      seen.push(asked, answer);
      await Promise.resolve();
    };

    await target.askAsync(async () => await Promise.resolve(null), write);
    await target.askAsync(async t => await Promise.resolve(t.folder), write);

    expect(seen).toEqual([target, "/work/alpha"]);
  });

  it("carries the repository, branch and commit it was asked for, not the files", () => {
    const seen: GitSeenRepository = new GitWriteTarget("/work/alpha", GitFixtures.status([], null, { repository: "r1" })).seen;

    expect(seen).toEqual(new GitSeenRepository("r1", "main", "0123456789abcdef0123456789abcdef01234567"));
  });
});
