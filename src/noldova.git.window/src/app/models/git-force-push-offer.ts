/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";
import type { GitStatus } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";

// A force push the person may make after a push refused as behind: the folder, its branch, the upstream and the upstream's
// commit the status read, which the push leases. A push-refused notification's Force push action carries it as its arguments.
export class GitForcePushOffer {
  public readonly folder: string;
  public readonly branch: string;
  public readonly upstream: string;
  public readonly expected: string;

  public constructor(folder: string, branch: string, upstream: string, expected: string) {
    this.folder = folder;
    this.branch = branch;
    this.upstream = upstream;
    this.expected = expected;
  }

  public static of(folder: string, status: GitStatus | null): GitForcePushOffer | null {
    const upstream = status?.upstream ?? null;
    if (Object.isNull(status) || Object.isNull(status.branch) || Object.isNull(upstream) || upstream.behind === 0 || Object.isNull(upstream.id))
      return null;
    return new GitForcePushOffer(folder, status.branch, upstream.name, upstream.id);
  }

  // Throws JsonException for anything but an object with the four texts, as a run of the command without arguments.
  public static fromJson(value: unknown): GitForcePushOffer {
    const reader: JsonReader = JsonReader.fromValue(value);
    return new GitForcePushOffer(reader.readString(Resources.forcePushFolderField), reader.readString(Resources.forcePushBranchField),
      reader.readString(Resources.forcePushUpstreamField), reader.readString(Resources.forcePushExpectedField));
  }

  public toJson(): JsonObject {
    return {
      [Resources.forcePushFolderField]: this.folder, [Resources.forcePushBranchField]: this.branch, [Resources.forcePushUpstreamField]: this.upstream,
      [Resources.forcePushExpectedField]: this.expected
    };
  }
}
