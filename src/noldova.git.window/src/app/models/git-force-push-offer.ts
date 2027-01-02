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

// A force push the person may make after a push refused as behind: the folder, its branch, the upstream, the upstream's
// commit the status read, which the push leases, and the mark of the addresses the refused push would have gone to. A push-refused notification's Force push action carries it as its arguments.
export class GitForcePushOffer {
  public readonly folder: string;
  public readonly branch: string;
  public readonly upstream: string;
  public readonly expected: string;
  public readonly head: string;
  public readonly basedOn: string;
  public readonly destination: string | null;

  public constructor(folder: string, branch: string, upstream: string, expected: string, head: string, basedOn: string, destination: string | null) {
    this.folder = folder;
    this.branch = branch;
    this.upstream = upstream;
    this.expected = expected;
    this.head = head;
    this.basedOn = basedOn;
    this.destination = destination;
  }

  public static of(folder: string, status: GitStatus | null, destination: string | null): GitForcePushOffer | null {
    const upstream = status?.upstream ?? null;
    if (Object.isNull(status) || Object.isNull(status.branch) || Object.isNull(status.head) || Object.isNull(upstream) || upstream.behind === 0 || Object.isNull(upstream.id)
      || Object.isNull(destination))
      return null;
    return new GitForcePushOffer(folder, status.branch, upstream.name, upstream.id, status.head, status.fingerprint, destination);
  }

  // An offer without a mark, from a notification an older version posted, can't say where the refused push went, so it matches nothing.
  public matches(folder: string | null, status: GitStatus | null): boolean {
    return !Object.isNull(this.destination) && folder === this.folder && status?.branch === this.branch && status.head === this.head && status.fingerprint === this.basedOn
      && status.upstream?.name === this.upstream && status.upstream.id === this.expected;
  }

  public static fromJson(value: unknown): GitForcePushOffer {
    const reader: JsonReader = JsonReader.fromValue(value);
    return new GitForcePushOffer(reader.readString(Resources.forcePushFolderField), reader.readString(Resources.forcePushBranchField),
      reader.readString(Resources.forcePushUpstreamField), reader.readString(Resources.forcePushExpectedField),
      reader.readString(Resources.forcePushHeadField), reader.readString(Resources.forcePushBasedOnField),
      reader.hasField(Resources.forcePushDestinationField) ? reader.readNullableString(Resources.forcePushDestinationField) : null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.forcePushFolderField]: this.folder, [Resources.forcePushBranchField]: this.branch, [Resources.forcePushUpstreamField]: this.upstream,
      [Resources.forcePushExpectedField]: this.expected, [Resources.forcePushHeadField]: this.head, [Resources.forcePushBasedOnField]: this.basedOn,
      [Resources.forcePushDestinationField]: this.destination
    };
  }
}
