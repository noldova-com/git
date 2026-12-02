/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";
import { CommandContribution } from "@noldova/desktop.window";

import { GitForcePushOffer } from "../models/git-force-push-offer.ts";
import { Resources } from "../../resources.ts";
import type { GitViewStateService } from "./git-view-state.service.ts";

export class GitViewCommands {
  private static readonly front: WritableSignal<GitViewStateService | null> = signal<GitViewStateService | null>(null);

  public static attach(state: GitViewStateService): () => void {
    GitViewCommands.front.set(state);
    return () => {
      if (GitViewCommands.front() === state)
        GitViewCommands.front.set(null);
    };
  }

  public static contributions(): readonly CommandContribution[] {
    return [
      GitViewCommands.of(Resources.fetchCommand, Resources.fetchTitle, Resources.historyActionIcons.Fetch, null, t => t.canWrite(),
        (t, commandArguments) => t.fetchAsync(Object.isNull(commandArguments) ? null : JsonReader.fromValue(commandArguments).readString(Resources.fetchFolderField))),
      GitViewCommands.of(Resources.pullCommand, Resources.pullTitle, Resources.pullIcon, null, t => t.canPull(), t => t.pullAsync()),
      GitViewCommands.of(Resources.pushCommand, Resources.pushTitle, Resources.pushIcon, Resources.pushKey, t => t.canPush(), t => t.pushAsync()),
      GitViewCommands.of(Resources.stashCommand, Resources.stashTitle, Resources.stashIcon, Resources.stashKey, t => t.canStash(), t => t.stashAsync()),
      GitViewCommands.of(Resources.stageAllCommand, Resources.stageAllTitle, Resources.stageIcon, null, t => t.canStageAll(), t => t.stageAllAsync()),
      GitViewCommands.of(Resources.commitCommand, Resources.commitTitle, Resources.commitIcon, null, t => t.canCommit(), t => t.commitAsync(t.commitMessage())),
      GitViewCommands.of(Resources.newBranchCommand, Resources.newBranchTitle, Resources.statusBarBranchIcon, Resources.newBranchKey, t => t.canWrite(),
        t => t.newBranchAsync()),
      GitViewCommands.forcePush()
    ];
  }

  // Only a push-refused notification's Force push runs it, with the offer as its arguments: it is disabled without them, so
  // command search leaves it out, no menu or agent tool names it, and a run without them throws before anything is pushed.
  // It asks first, as the view's own offer did, and pushes only for the folder the front view shows. Fetch takes the folder a
  // push-refused notification offered it for, as `{ folder }`, and fetches only while the front view shows it.
  private static forcePush(): CommandContribution {
    return new CommandContribution(Resources.forcePushChangesCommand, Resources.forcePushLabel, Resources.pushIcon, null, async commandArguments => {
      const offer: GitForcePushOffer = GitForcePushOffer.fromJson(commandArguments);
      await GitViewCommands.front()?.offerForcePushAsync(offer);
      return null;
    }, commandArguments => !Object.isNull(commandArguments));
  }

  private static of(name: string, title: string, icon: string, key: string | null, can: (state: GitViewStateService) => boolean,
    run: (state: GitViewStateService, commandArguments: unknown) => Promise<unknown>): CommandContribution {
    const ready = (): GitViewStateService | null => {
      const state: GitViewStateService | null = GitViewCommands.front();
      return !Object.isNull(state) && can(state) ? state : null;
    };
    return new CommandContribution(name, title, icon, key, async commandArguments => {
      const state: GitViewStateService | null = ready();
      if (!Object.isNull(state))
        await run(state, commandArguments);
      return null;
    }, () => !Object.isNull(ready()));
  }
}
