/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type Signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";

import { Resources } from "../../resources.ts";
import { RunDocument } from "../models/run-document.ts";
import { RunJobLink } from "../models/run-job-link.ts";

export class RunPages {
  private static readonly chosen: WeakMap<IWindowPartContext, WritableSignal<RunJobLink | null>> = new WeakMap();

  public static chosenIn(context: IWindowPartContext): Signal<RunJobLink | null> {
    return RunPages.choiceOf(context).asReadonly();
  }

  public static open(context: IWindowPartContext, url: string, place: string | null, title: string): boolean {
    const link: RunJobLink | null = RunJobLink.of(url);
    if (Object.isNull(link) || link.run.place !== place)
      return false;
    RunPages.choiceOf(context).set(link);
    context.openDocument(Resources.runDocument, RunDocument.instanceOf(link.run), title);
    return true;
  }

  private static choiceOf(context: IWindowPartContext): WritableSignal<RunJobLink | null> {
    const choice: WritableSignal<RunJobLink | null> = RunPages.chosen.get(context) ?? signal<RunJobLink | null>(null);
    RunPages.chosen.set(context, choice);
    return choice;
  }
}
