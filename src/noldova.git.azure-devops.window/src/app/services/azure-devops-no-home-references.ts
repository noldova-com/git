/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";

import type { ILinkReferenceSource, LinkReference, LinkReferenceMatch } from "@noldova/ui.components.angular";

import type { AzureDevOpsReferenceSource } from "./azure-devops-reference-source.ts";

export class AzureDevOpsNoHomeReferences implements ILinkReferenceSource {
  private readonly source: AzureDevOpsReferenceSource;

  public constructor(source: AzureDevOpsReferenceSource) {
    this.source = source;
  }

  public find(url: string): Signal<LinkReference | null> | null {
    return this.source.findWithoutAction(url);
  }

  public findText(text: string): readonly LinkReferenceMatch[] {
    return this.source.findText(text);
  }
}
