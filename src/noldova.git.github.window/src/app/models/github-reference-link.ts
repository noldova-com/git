/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { HostActivityReference, type HostReference, type ReferenceKind } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class GitHubReferenceLink {
  public readonly reference: HostReference | HostActivityReference;
  public readonly kind: ReferenceKind;

  public constructor(reference: HostReference | HostActivityReference, kind: ReferenceKind) {
    this.reference = reference;
    this.kind = kind;
  }

  public get key(): string {
    return GitHubReferenceLink.keyOf(this.reference).toLowerCase();
  }

  public static keyOf(reference: HostReference | HostActivityReference): string {
    const text: string = reference instanceof HostActivityReference
      ? Resources.formatActivityKey(reference.kind, reference.owner, reference.repository, reference.id) : reference.text;
    return Object.isNull(reference.place) ? text : `${reference.place}/${text}`;
  }
}
