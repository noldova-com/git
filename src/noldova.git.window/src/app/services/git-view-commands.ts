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

import { GitViewPhase } from "../enums/git-view-phase.ts";
import { GitForcePushOffer } from "../models/git-force-push-offer.ts";
import { Resources } from "../../resources.ts";
import type { GitActionNotices } from "./git-action-notices.ts";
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

  // The view's commands, and the actions a push-refused notification carries, which take the notices to say why they
  // can't act.
  public static contributions(notices: GitActionNotices): readonly CommandContribution[] {
    return [
      GitViewCommands.fetch(notices),
      GitViewCommands.of(Resources.pullCommand, Resources.pullTitle, Resources.pullIcon, null, t => t.canPull(), t => t.pullAsync()),
      GitViewCommands.of(Resources.pushCommand, Resources.pushTitle, Resources.pushIcon, Resources.pushKey, t => t.canPush(), t => t.pushAsync()),
      GitViewCommands.of(Resources.stashCommand, Resources.stashTitle, Resources.stashIcon, Resources.stashKey, t => t.canStash(), t => t.stashAsync()),
      GitViewCommands.of(Resources.stageAllCommand, Resources.stageAllTitle, Resources.stageIcon, null, t => t.canStageAll(), t => t.stageAllAsync()),
      GitViewCommands.of(Resources.commitCommand, Resources.commitTitle, Resources.commitIcon, null, t => t.canCommit(), t => t.commitAsync(t.commitMessage())),
      GitViewCommands.of(Resources.newBranchCommand, Resources.newBranchTitle, Resources.statusBarBranchIcon, Resources.newBranchKey, t => t.canWrite(),
        t => t.newBranchAsync()),
      GitViewCommands.forcePush(notices)
    ];
  }

  // Fetch for the front view's repository, or, with `{ folder }` as a push-refused notification's Fetch runs it, for that
  // folder only.
  private static fetch(notices: GitActionNotices): CommandContribution {
    const plain: CommandContribution = GitViewCommands.of(Resources.fetchCommand, Resources.fetchTitle, Resources.historyActionIcons.Fetch, null, t => t.canWrite(),
      t => t.fetchAsync());
    return new CommandContribution(Resources.fetchCommand, Resources.fetchTitle, Resources.historyActionIcons.Fetch, null, async commandArguments => {
      if (Object.isNull(commandArguments))
        return await plain.runAsync(null);
      const folder: string = JsonReader.fromValue(commandArguments).readString(Resources.fetchFolderField);
      await GitViewCommands.offeredAsync(notices, folder, Resources.fetchOfferLabel, Resources.fetchVerb, async state => await state.fetchAsync());
      return null;
    }, commandArguments => !Object.isNull(commandArguments) || plain.isEnabled(null));
  }

  // Only a push-refused notification's Force push runs it, with the offer as its arguments: it is disabled without them, so
  // command search leaves it out, no menu or agent tool names it, and a run without them throws before anything is pushed.
  // It asks first, as the view's own offer did, and pushes only for the folder the front view shows.
  private static forcePush(notices: GitActionNotices): CommandContribution {
    return new CommandContribution(Resources.forcePushChangesCommand, Resources.forcePushLabel, Resources.pushIcon, null, async commandArguments => {
      const offer: GitForcePushOffer = GitForcePushOffer.fromJson(commandArguments);
      await GitViewCommands.offeredAsync(notices, offer.folder, Resources.forcePushLabel, Resources.forcePushVerb, async state => await state.offerForcePushAsync(offer));
      return null;
    }, commandArguments => !Object.isNull(commandArguments));
  }

  // A notification's action acts on its own repository only: with no Git view, or another repository shown, it says to show
  // that repository first; while Git is busy there, during another action or a read, it says to try again after; and when
  // the view couldn't read it, as for a folder that isn't a repository or a Git that is missing, it says so.
  private static async offeredAsync(notices: GitActionNotices, folder: string, action: string, verb: string,
    act: (state: GitViewStateService) => Promise<unknown>): Promise<void> {
    const state: GitViewStateService | null = GitViewCommands.front();
    const title: string = Resources.formatRepositoryAction(action, folder);
    if (Object.isNull(state) || state.folder() !== folder)
      await notices.warnAsync(title, Resources.formatShowRepositoryFirst(verb, folder));
    else if (state.canWrite())
      await act(state);
    else if (state.busy() || state.phase() === GitViewPhase.Loading)
      await notices.warnAsync(title, Resources.formatRepositoryBusy(verb, folder));
    else
      await notices.warnAsync(title, Resources.formatRepositoryUnread(verb, folder));
  }

  private static of(name: string, title: string, icon: string, key: string | null, can: (state: GitViewStateService) => boolean,
    run: (state: GitViewStateService) => Promise<unknown>): CommandContribution {
    const ready = (): GitViewStateService | null => {
      const state: GitViewStateService | null = GitViewCommands.front();
      return !Object.isNull(state) && can(state) ? state : null;
    };
    return new CommandContribution(name, title, icon, key, async () => {
      const state: GitViewStateService | null = ready();
      if (!Object.isNull(state))
        await run(state);
      return null;
    }, () => !Object.isNull(ready()));
  }
}
