/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { GitStatus, StatusUpstream } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";

// What a Push button says before the click: how many commits go and where, as the runtime's push sends them, to the branch of the same name on the branch's remote.
export class GitPushLabel {
  public static of(status: GitStatus | null): string {
    const upstream: StatusUpstream | null = status?.upstream ?? null;
    if (Object.isNull(status) || Object.isNull(upstream))
      return Resources.pushLabel;
    const prefix: string | null = Object.isNull(status.remote) ? null : Resources.formatRemotePrefix(status.remote.name);
    if (Object.isNull(status.branch) || Object.isNull(prefix) || upstream.gone || !upstream.name.startsWith(prefix))
      return Resources.formatPush(upstream.ahead);
    return upstream.name === prefix + status.branch ? Resources.formatPushTo(upstream.ahead, upstream.name)
      : Resources.formatPushOtherName(upstream.ahead, status.branch, upstream.name);
  }
}
