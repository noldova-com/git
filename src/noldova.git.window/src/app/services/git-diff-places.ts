/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Injectable } from "@angular/core";
import type { DiffPlace } from "@noldova/code.editor.diff.angular";
import "@noldova/context.core";

import { GitDiffPlace } from "../models/git-diff-place.ts";
import type { GitDiffTarget } from "../models/git-diff-target.ts";
import { GitDiffTexts } from "../models/git-diff-texts.ts";
import { Resources } from "../../resources.ts";

// Where the person left the diffs of the last files, in memory only, so a file's diff opens there again while its texts are the same.
@Injectable({ providedIn: "root" })
export class GitDiffPlaces {
  private readonly places: Map<string, GitDiffPlace> = new Map<string, GitDiffPlace>();

  public keep(target: GitDiffTarget, texts: GitDiffTexts, place: DiffPlace | null): void {
    const instance: string = target.toInstance();
    this.places.delete(instance);
    if (Object.isNull(place))
      return;
    this.places.set(instance, new GitDiffPlace(texts, place));
    for (const oldest of [...this.places.keys()].slice(0, -Resources.diffPlacesKept))
      this.places.delete(oldest);
  }

  public placeOf(target: GitDiffTarget, texts: GitDiffTexts): DiffPlace | null {
    const kept: GitDiffPlace | undefined = this.places.get(target.toInstance());

    return kept?.texts.equals(texts) === true ? kept.place : null;
  }
}
