/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { JsonException } from "@noldova/context.json";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostingProtocolException, type HostReference, HostReferenceList } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class PullRequestEvents {
  public static follow(context: IWindowPartContext, changed: (references: readonly HostReference[]) => void): () => void {
    return PullRequestEvents.listen(context, GitHubNames.pullRequestsChangedEvent, changed);
  }

  public static followLive(context: IWindowPartContext, changed: (references: readonly HostReference[]) => void): () => void {
    return PullRequestEvents.listen(context, GitHubNames.livePullRequestsChangedEvent, changed);
  }

  private static listen(context: IWindowPartContext, event: string, changed: (references: readonly HostReference[]) => void): () => void {
    return context.onEvent(event, payload => {
      let list: HostReferenceList;
      try {
        list = HostReferenceList.fromJson(payload);
      }
      catch (error) {
        if (!(error instanceof JsonException || error instanceof HostingProtocolException))
          throw error;
        context.log(Resources.formatEventUnread(event, String(error)));
        return;
      }
      changed(list.references);
    });
  }
}
