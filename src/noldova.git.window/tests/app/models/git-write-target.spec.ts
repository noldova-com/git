/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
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

  it.each([
    ["the same repository on the same branch and commit", "/work/alpha", {}, true], ["another repository", "/work/beta", {}, false],
    ["another branch", "/work/alpha", { branch: "topic" }, false], ["another commit", "/work/alpha", { head: "a".repeat(40) }, false]
  ] as const)("takes a newer status only of %s", (_name, folder, options, isTaken) => {
    const newest: GitWriteTarget = new GitWriteTarget(folder, GitFixtures.status([], null, { fingerprint: "f2", ...options }));

    expect(target.renewed(newest)).toBe(isTaken ? newest : target);
    expect(target.renewed(null)).toBe(target);
  });
});
