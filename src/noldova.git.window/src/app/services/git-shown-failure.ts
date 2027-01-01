/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { CommandRun, NotificationAction, QualifiedName } from "@noldova/desktop.protocol";

import { Resources } from "../../resources.ts";
import { GitCommandAsk } from "../models/git-command-ask.ts";
import { GitRuntimeClient } from "./git-runtime-client.ts";

// A failure as the person reads it: its sentence, and the failed git command, when the command log can show what git printed for it.
export class GitShownFailure {
  public readonly message: string;
  public readonly folder: string | null;
  public readonly commandId: string | null;

  public constructor(message: string, folder: string | null = null, commandId: string | null = null) {
    this.message = message;
    this.folder = folder;
    this.commandId = commandId;
  }

  // `message` is what it says in place of the failure's own.
  public static of(error: unknown, folder: string | null, message: string = GitShownFailure.messageOf(error)): GitShownFailure {
    return new GitShownFailure(message, folder, GitRuntimeClient.failureOf(error)?.commandId ?? null);
  }

  public static messageOf(error: unknown): string {
    return GitRuntimeClient.failureOf(error)?.message ?? (error instanceof Error ? error.message : String(error));
  }

  public withMessage(message: string): GitShownFailure {
    return new GitShownFailure(message, this.folder, this.commandId);
  }

  // What a notification of it offers: the command log at the failed command.
  public get actions(): readonly NotificationAction[] {
    return Object.isNull(this.folder) || Object.isNull(this.commandId) ? []
      : [new NotificationAction(Resources.showDetailsLabel, new CommandRun(QualifiedName.parse(Resources.openCommandLogCommand), new GitCommandAsk(this.folder, this.commandId).toJson()))];
  }
}
