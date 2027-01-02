/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { GitNames, UntrustedSource } from "@noldova/git.protocol";
import { describe, test } from "vitest";

import { CommitHookFailedException } from "../../src/exceptions/commit-hook-failed.exception.ts";
import { ContinueMarkersLeftException } from "../../src/exceptions/continue-markers-left.exception.ts";
import { GitFailedException } from "../../src/exceptions/git-failed.exception.ts";
import { IndexLockedException } from "../../src/exceptions/index-locked.exception.ts";
import { PushRejectedException } from "../../src/exceptions/push-rejected.exception.ts";
import { PushRemoteAheadException } from "../../src/exceptions/push-remote-ahead.exception.ts";
import { UpstreamNotSetException } from "../../src/exceptions/upstream-not-set.exception.ts";
import { PersonSentences } from "../../src/services/person-sentences.ts";

describe("PersonSentences", () => {
  const output = { text: "fatal: no", source: UntrustedSource.Repository };
  const failed = new GitFailedException("merge", output);

  test.each([
    ["The push failed.", [GitNames.pushMethod, GitNames.forcePushMethod]],
    ["The pull failed.", [GitNames.pullMethod]],
    ["The fetch failed.", [GitNames.fetchMethod]],
    ["The clone failed.", [GitNames.cloneMethod]],
    ["The commit failed.", [GitNames.commitMethod, GitNames.amendMethod]],
    ["The merge failed.", [GitNames.mergeMethod, GitNames.continueOperationMethod, GitNames.abortOperationMethod, GitNames.skipOperationMethod]],
    ["The rebase failed.", [GitNames.rebaseMethod]],
    ["The cherry-pick failed.", [GitNames.cherryPickMethod]],
    ["The revert failed.", [GitNames.revertMethod]],
    ["The reset failed.", [GitNames.resetMethod]],
    ["The undo failed.", [GitNames.undoMethod, GitNames.undoCommitMethod]],
    ["Couldn't switch the branch.", [GitNames.switchBranchMethod]],
    ["Couldn't change the branch or tag.", [GitNames.createBranchMethod, GitNames.createBranchAtMethod, GitNames.renameBranchMethod, GitNames.deleteBranchMethod,
      GitNames.createTagMethod, GitNames.deleteTagMethod]],
    ["The stash action failed.", [GitNames.stashMethod, GitNames.stashApplyMethod, GitNames.stashPopMethod, GitNames.stashDropMethod]],
    ["Couldn't stage or unstage the changes.", [GitNames.stageMethod, GitNames.unstageMethod, GitNames.stageLinesMethod, GitNames.unstageLinesMethod,
      GitNames.stageChangeMethod, GitNames.unstageChangeMethod]],
    ["Couldn't change the files.", [GitNames.discardMethod, GitNames.saveFileMethod, GitNames.resolveConflictMethod]],
    ["Couldn't create the repository.", [GitNames.initMethod]],
    ["Git couldn't read the repository.", [GitNames.statusMethod, GitNames.diffMethod, GitNames.loadDiffMethod]]
  ])("says what failed in the person's words: %s", (sentence, methods) => {
    assert.deepEqual(methods.map(t => PersonSentences.of(t, failed, false)), methods.map(() => sentence));
  });

  test("says that git couldn't read when the action's git failed at a read, so nothing was tried", () => {
    assert.equal(PersonSentences.of(GitNames.pushMethod, failed, true), "Git couldn't read the repository.");
  });

  test("keeps what a failure says by itself, in the person's words where its message names the output an agent gets", () => {
    const sentenceOf = (error: unknown): string | null => PersonSentences.of(GitNames.pushMethod, error, false);

    assert.deepEqual([new CommitHookFailedException(output), new PushRejectedException(output), new PushRemoteAheadException(output), new UpstreamNotSetException(output),
      new ContinueMarkersLeftException(output)].map(sentenceOf), [
      "The commit failed. A hook in the repository may have refused it.",
      "The remote refused the push.",
      "The remote has commits this branch doesn't. Fetch, then merge or rebase, and push again.",
      "The push went through, but the branch's upstream couldn't be set.",
      "A file still has conflict markers. Remove them, then continue."
    ]);
    const locked = new IndexLockedException();
    assert.deepEqual([sentenceOf(locked), sentenceOf(new Error("Something else."))], [locked.message, null]);
  });
});
