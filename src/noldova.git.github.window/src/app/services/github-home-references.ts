/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";

import "@noldova/context.core";
import type { ILinkReferenceSource, LinkReference, LinkReferenceMatch } from "@noldova/ui.components.angular";

import type { GitHubHome } from "../models/github-home.ts";
import { GitHubReferenceLinks } from "./github-reference-links.ts";

export class GitHubHomeReferences implements ILinkReferenceSource {
  private readonly source: ILinkReferenceSource;
  private readonly home: GitHubHome;

  public constructor(source: ILinkReferenceSource, home: GitHubHome) {
    this.source = source;
    this.home = home;
  }

  public find(url: string, text: string): Signal<LinkReference | null> | null {
    return this.source.find(url, text);
  }

  public findText(text: string): readonly LinkReferenceMatch[] {
    return GitHubReferenceLinks.inText(text, this.home);
  }
}
