/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { GitNames } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitFailureException } from "../exceptions/git-failure.exception.ts";
import { Resources } from "../resources.ts";

// What the person reads when git failed and nothing says why in a better way: what they asked for, without git's words, which Show details opens.
export class PersonSentences {
  private static readonly SENTENCES: ReadonlyMap<string, string> = new Map([
    [GitNames.pushMethod, Resources.formatActionFailed(Resources.pushCommand)],
    [GitNames.forcePushMethod, Resources.formatActionFailed(Resources.pushCommand)],
    [GitNames.pullMethod, Resources.formatActionFailed(Resources.pullCommand)],
    [GitNames.fetchMethod, Resources.formatActionFailed(Resources.fetchCommand)],
    [GitNames.cloneMethod, Resources.formatActionFailed(Resources.cloneCommand)],
    [GitNames.commitMethod, Resources.formatActionFailed(Resources.commitCommand)],
    [GitNames.amendMethod, Resources.formatActionFailed(Resources.commitCommand)],
    [GitNames.mergeMethod, Resources.formatActionFailed(Resources.mergeCommand)],
    [GitNames.rebaseMethod, Resources.formatActionFailed(Resources.rebaseCommand)],
    [GitNames.cherryPickMethod, Resources.formatActionFailed(Resources.cherryPickCommand)],
    [GitNames.revertMethod, Resources.formatActionFailed(Resources.revertCommand)],
    [GitNames.resetMethod, Resources.formatActionFailed(Resources.resetCommand)],
    [GitNames.undoMethod, Resources.undoFailed],
    [GitNames.undoCommitMethod, Resources.undoFailed],
    [GitNames.switchBranchMethod, Resources.switchFailed],
    [GitNames.createBranchMethod, Resources.refFailed],
    [GitNames.createBranchAtMethod, Resources.refFailed],
    [GitNames.renameBranchMethod, Resources.refFailed],
    [GitNames.deleteBranchMethod, Resources.refFailed],
    [GitNames.createTagMethod, Resources.refFailed],
    [GitNames.deleteTagMethod, Resources.refFailed],
    [GitNames.stashMethod, Resources.stashFailed],
    [GitNames.stashApplyMethod, Resources.stashFailed],
    [GitNames.stashPopMethod, Resources.stashFailed],
    [GitNames.stashDropMethod, Resources.stashFailed],
    [GitNames.stageMethod, Resources.stageFailed],
    [GitNames.unstageMethod, Resources.stageFailed],
    [GitNames.stageLinesMethod, Resources.stageFailed],
    [GitNames.unstageLinesMethod, Resources.stageFailed],
    [GitNames.stageChangeMethod, Resources.stageFailed],
    [GitNames.unstageChangeMethod, Resources.stageFailed],
    [GitNames.discardMethod, Resources.filesFailed],
    [GitNames.saveFileMethod, Resources.filesFailed],
    [GitNames.resolveConflictMethod, Resources.filesFailed],
    [GitNames.initMethod, Resources.initFailed]
  ]);
  private static readonly OPERATION_METHODS: readonly string[] = [GitNames.continueOperationMethod, GitNames.abortOperationMethod, GitNames.skipOperationMethod];

  // Null for what isn't a failure of git with a message of this module.
  public static of(method: string, error: unknown, isRead: boolean): string | null {
    if (!(error instanceof GitFailureException))
      return null;
    if (!(error instanceof GitFailedException) || isRead)
      return error.personMessage;
    // The merge, rebase, cherry-pick or revert in progress, which the failed command names.
    if (PersonSentences.OPERATION_METHODS.includes(method))
      return Resources.formatActionFailed(error.command);
    return PersonSentences.SENTENCES.get(method) ?? error.personMessage;
  }
}
