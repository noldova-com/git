/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { HostRepository, HostRepositoryList, RepositoryListQuery, RepositorySearch } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { AzureCredential } from "../../src/models/azure-credential.ts";
import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { AzureApi } from "../../src/services/azure-api.ts";
import { AzureReads } from "../../src/services/azure-reads.ts";
import { FakeAzure, FakeToken, SeveralAccounts } from "../fixtures/fake-azure.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const monalisaToken: AzureCredential = AzureCredential.ofToken("monalisa-token");
const octocatToken: AzureCredential = AzureCredential.ofToken("octocat-token");

class Payloads {
  public static repository(project: string, name: string, overrides: Readonly<Record<string, unknown>> = {}, visibility: string | null = "private"): Readonly<Record<string, unknown>> {
    return {
      id: `${project}-${name}`, name, remoteUrl: `https://fabrikam@dev.azure.com/fabrikam/${project}/_git/${name}`,
      webUrl: `https://dev.azure.com/fabrikam/${project}/_git/${name}`, project: { name: project, ...Object.isNull(visibility) ? {} : { visibility } }, ...overrides
    };
  }
}

class Failures {
  public static codeOf(error: unknown): string | null {
    return error instanceof MethodFailureException ? error.failure.code : null;
  }
}

describe("AzureReads repositories", () => {
  it("reads the Git repositories of every project in the account's organization by project and name, each owned by its project with its fork mark, leaving out disabled ones", async () => {
    const azure = new FakeAzure();
    const reads = new AzureReads(new AzureApi(azure.fetch), new SeveralAccounts([new SignedInAccount(1, "monalisa", "fabrikam", monalisaToken),
      new SignedInAccount(2, "octocat", "contoso", octocatToken)]), new FakeModuleLog());
    azure.answer(FakeAzure.json({ count: 4, value: [Payloads.repository("Website", "web"), Payloads.repository("api", "Service", {}, "public"), Payloads.repository("Website", "Archive", { isDisabled: true }),
      Payloads.repository("Website", "docs", { isDisabled: false, isFork: true }, null)] }));

    const list = await reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal);

    assert.deepEqual(list, new HostRepositoryList([new HostRepository("api/Service", "https://dev.azure.com/fabrikam/api/_git/Service", false, null, "api", false),
      new HostRepository("Website/docs", "https://dev.azure.com/fabrikam/Website/_git/docs", true, null, "Website", true),
      new HostRepository("Website/web", "https://dev.azure.com/fabrikam/Website/_git/web", true, null, "Website", false)], false));
    assert.deepEqual(azure.requests.map(t => [t.url, t.header("Authorization")]), [["https://dev.azure.com/fabrikam/_apis/git/repositories?api-version=7.1",
      monalisaToken.authorization]]);
  });

  it("asks Azure DevOps on every read, fresh or not, as it keeps no answer", async () => {
    const azure = new FakeAzure();
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    azure.answer(FakeAzure.json({ value: [Payloads.repository("Website", "web")] }), FakeAzure.json({ value: [Payloads.repository("Website", "web"), Payloads.repository("Website", "docs")] }),
      FakeAzure.json({ value: [] }));

    const lists = [await reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal), await reads.readRepositoriesAsync(new RepositoryListQuery(1, true), signal),
      await reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal)];

    assert.deepEqual([lists.map(t => t.rows.length), azure.requests.length], [[1, 2, 0], 3]);
  });

  it("keeps the first 300 by name and tells there are more, and none from an answer the host doesn't find", async () => {
    const azure = new FakeAzure();
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    azure.answer(FakeAzure.json({ value: Array.from({ length: 301 }, (_t, i) => Payloads.repository("Website", `repo-${String(i).padStart(3, "0")}`)) }),
      FakeAzure.json({}, 404));

    const lists = [await reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal), await reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal)];

    assert.deepEqual(lists.map(t => [t.rows.length, t.rows.at(-1)?.name, t.hasMore]), [[300, "Website/repo-299", true], [0, undefined, false]]);
  });

  it("searches the whole organization's list before its first 300, keeping the repositories whose name holds the text, ignoring case", async () => {
    const azure = new FakeAzure();
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    azure.answer(FakeAzure.json({ value: [...Array.from({ length: 301 }, (_t, i) => Payloads.repository("Website", `repo-${String(i).padStart(3, "0")}`)),
      Payloads.repository("Website", "zz-Portal"), Payloads.repository("Website", "zz-old-portal", { isDisabled: true })] }));

    const list = await reads.searchRepositoriesAsync(new RepositorySearch(1, "PORTAL"), signal);

    assert.deepEqual([list.rows.map(t => t.name), list.hasMore], [["Website/zz-Portal"], false]);
  });

  it("answers signed out without asking the host for an account that isn't signed in to an organization, and once the account changed while it read", async () => {
    const azure = new FakeAzure();
    const noOrganization = new AzureReads(new AzureApi(azure.fetch), new FakeToken("azure-token", null), new FakeModuleLog());
    const signedOut = new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog());
    const switching = new SeveralAccounts([new SignedInAccount(1, "monalisa", "fabrikam", monalisaToken)]);
    const switched = new AzureReads(new AzureApi(azure.fetch), switching, new FakeModuleLog());
    const release = azure.hold();

    const reading = switched.readRepositoriesAsync(new RepositoryListQuery(1, false), signal);
    await azure.askedAsync(1);
    switching.held = [];
    release(FakeAzure.json({ value: [Payloads.repository("Website", "web")] }));
    const lists = [await noOrganization.readRepositoriesAsync(new RepositoryListQuery(1, false), signal), await signedOut.readRepositoriesAsync(new RepositoryListQuery(1, false), signal),
      await switched.readRepositoriesAsync(new RepositoryListQuery(2, false), signal), await reading];

    assert.deepEqual(lists, Array.from({ length: 4 }, () => HostRepositoryList.signedOut()));
    assert.equal(azure.requests.length, 1);
  });

  it("tells the sign-in when the host refuses the token, and fails as unavailable on an answer it can't read", async () => {
    const answers = [FakeAzure.json({ message: "Unauthorized" }, 401), FakeAzure.json({ value: [Payloads.repository("Website", "web", { webUrl: "http://dev.azure.com/x" })] }),
      FakeAzure.json({ value: [{ name: "web" }] })];
    const tokens = answers.map(() => new FakeToken());

    const failures = await Promise.all(answers.map((answer, i) => {
      const azure = new FakeAzure();
      azure.answer(answer);
      return new AzureReads(new AzureApi(azure.fetch), tokens[i] ?? new FakeToken(), new FakeModuleLog()).readRepositoriesAsync(new RepositoryListQuery(1, false), signal)
        .then(() => null, Failures.codeOf);
    }));

    assert.deepEqual(failures, [FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable]);
    assert.deepEqual(tokens.map(t => t.callsOf("refusedAsync").length), [1, 0, 0]);
  });
});
