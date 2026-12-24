/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { HostActivityReference } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";
import { GitHubReferenceLinks } from "../services/github-reference-links.ts";

export class RunJobLink {
  public readonly run: HostActivityReference;
  public readonly job: string;

  public constructor(run: HostActivityReference, job: string) {
    this.run = run;
    this.job = job;
  }

  public static of(url: string): RunJobLink | null {
    const reference = GitHubReferenceLinks.ofAnyServer(url)?.reference ?? null;
    const job: string | undefined = Resources.runJobPattern.exec(URL.parse(url)?.pathname ?? String.empty)?.[1];
    return !(reference instanceof HostActivityReference) || Object.isUndefined(job) ? null : new RunJobLink(reference, job);
  }
}
