/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";
import { NotificationHandle } from "@noldova/desktop.window";
import type { FakeWindowPartContext } from "@noldova/desktop.window/testing";

// The notifications the Azure DevOps window posts for an action's end, and a wait for them.
export class ActionNotices {
  public static failed(action: string, message: string): NotificationPost {
    return new NotificationPost(QualifiedName.parse("git-azure-devops.actionFailed"), null, action, message, NotificationSeverity.Error, null, [], null);
  }

  public static warned(action: string, message: string): NotificationPost {
    return new NotificationPost(QualifiedName.parse("git-azure-devops.actionWarning"), null, action, message, NotificationSeverity.Warning, null, [], null);
  }

  public static done(action: string, message: string | null): NotificationPost {
    return new NotificationPost(QualifiedName.parse("git-azure-devops.actionDone"), null, action, message, NotificationSeverity.Success, null, [], null);
  }

  public static posted(context: FakeWindowPartContext): readonly unknown[] {
    return context.callsOf("postNotificationAsync").map(t => t[0]);
  }

  // Answers every post, and resolves once `count` have been posted.
  public static answerAsync(context: FakeWindowPartContext, count: number = 0): Promise<void> {
    return new Promise(resolve => {
      if (ActionNotices.posted(context).length >= count)
        resolve();
      context.answer("postNotificationAsync", async () => {
        if (ActionNotices.posted(context).length >= count)
          resolve();
        return await Promise.resolve(new NotificationHandle("n1", () => undefined));
      });
    });
  }
}
