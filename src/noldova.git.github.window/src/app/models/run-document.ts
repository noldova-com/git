/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { HostActivityReference, ReferenceKind } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";
import { GitHubReferenceLinks } from "../services/github-reference-links.ts";

export class RunDocument {
  public static instanceOf(run: HostActivityReference): string {
    return Resources.formatRunInstance(run.place ?? Resources.gitHubHost, run.owner, run.repository, run.id);
  }

  public static referenceOf(instance: string): HostActivityReference | null {
    const [host = String.empty, owner = String.empty, repository = String.empty, id = String.empty, ...after] = instance.split(Resources.slash);
    const reference = after.length > 0 ? null : GitHubReferenceLinks.ofAnyServer(Resources.formatRunPage(host, owner, repository, id))?.reference ?? null;
    return reference instanceof HostActivityReference && reference.kind === ReferenceKind.Run && RunDocument.instanceOf(reference) === instance ? reference : null;
  }
}
