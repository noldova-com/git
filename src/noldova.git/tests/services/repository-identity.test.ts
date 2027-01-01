/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { RepositoryIdentity } from "../../src/services/repository-identity.ts";

describe("RepositoryIdentity", () => {
  test("rethrows a failure that doesn't say the folder is gone", async () => {
    await assert.rejects(RepositoryIdentity.ofAsync(new RepositoryFolders("/a\0b", "/a\0b", "/a\0b")), { code: "ERR_INVALID_ARG_VALUE" });
  });
});
