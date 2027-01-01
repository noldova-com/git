/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type NotificationAction, NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";
import type { IWindowPartContext } from "@noldova/desktop.window";

import { Resources } from "../../resources.ts";

// Git's action results as Desktop's notifications, which toast and stay in the notification list until the person
// dismisses them: an error for an action refused or failed, a warning for one that went through with something to look
// at, and a success for one whose end shows nowhere else. Each module posts its own kinds, `<module>.actionFailed`,
// `<module>.actionWarning` and `<module>.actionDone`, which its manifest declares.
export class GitActionNotices {
  private readonly context: IWindowPartContext;
  private readonly module: string;

  public constructor(context: IWindowPartContext, module: string) {
    this.context = context;
    this.module = module;
  }

  // Titled by the action, as its control names it, with what went wrong as its text and what the person may do next.
  public async failAsync(action: string, message: string, actions: readonly NotificationAction[] = []): Promise<void> {
    await this.postAsync(Resources.actionFailedKind, action, message, NotificationSeverity.Error, actions);
  }

  public async warnAsync(action: string, message: string, actions: readonly NotificationAction[] = []): Promise<void> {
    await this.postAsync(Resources.actionWarningKind, action, message, NotificationSeverity.Warning, actions);
  }

  public async succeedAsync(action: string, message: string | null): Promise<void> {
    await this.postAsync(Resources.actionDoneKind, action, message, NotificationSeverity.Success);
  }

  private async postAsync(kind: string, title: string, text: string | null, severity: NotificationSeverity, actions: readonly NotificationAction[] = []): Promise<void> {
    await this.context.postNotificationAsync(new NotificationPost(QualifiedName.parse(`${this.module}${Resources.qualifiedNameSeparator}${kind}`), null, title, text,
      severity, null, actions, null));
  }
}
