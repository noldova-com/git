/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException } from "@noldova/context.json";
import { Failure, FailureCode, ShellClients } from "@noldova/desktop.protocol";
import { type EventChannel, type IRuntimePart, type IRuntimePartContext, MethodFailureException, type RequestContext, ServiceAccessException } from "@noldova/desktop.runtime";
import { AccountPick, AccountQuery, AuthorQuery, BranchQuery, CommitQuery, FolderQuery, HostActivityReference, HostAvatar, type HostBranch, type HostCommit,
  HostingProtocolException, HostReference, HostReferenceList, type HostRun, PullRequestActionRequest, PullRequestBatchQuery, PullRequestDraft, PullRequestFollow, PullRequestHeadsQuery,
  RepositoryAccount, RepositoryListQuery, RepositoryQuery, RepositorySearch, RunActionRequest, StepLogQuery } from "@noldova/git.hosting.protocol";
import { GitHubNames } from "@noldova/git.github.protocol";
import { GitNames, type GitRemote, GitRepositories } from "@noldova/git.protocol";

import { SignInMethod } from "./models/sign-in-method.ts";
import { TokenConnect } from "./models/token-connect.ts";
import { Resources } from "./resources.ts";
import { GitHubAccess } from "./services/github-access.ts";
import { GitHubAccounts } from "./services/github-accounts.ts";
import { GitHubApi } from "./services/github-api.ts";
import { GitHubAvatars } from "./services/github-avatars.ts";
import { GitHubDeviceFlow } from "./services/github-device-flow.ts";
import { GitHubEvents } from "./services/github-events.ts";
import { GitHubFolderUsers } from "./services/github-folder-users.ts";
import { GitHubPullRequestActions } from "./services/github-pull-request-actions.ts";
import { GitHubPullRequestBatch } from "./services/github-pull-request-batch.ts";
import { GitHubReads } from "./services/github-reads.ts";
import { GitHubRepositoryEvents } from "./services/github-repository-events.ts";
import { GitHubReferenceReader } from "./services/github-reference-reader.ts";
import { GitHubReferences } from "./services/github-references.ts";
import { GitHubRunActions } from "./services/github-run-actions.ts";
import { GitHubStepLogs } from "./services/github-step-logs.ts";
import { LivePullRequests } from "./services/live-pull-requests.ts";
import { GitHubTools } from "./tools/github-tools.ts";

export class RuntimePart implements IRuntimePart {
  private static readonly firstAccount: number = 1;

  private context: IRuntimePartContext | null = null;
  private accounts: GitHubAccounts | null = null;
  private tools: GitHubTools | null = null;
  private live: LivePullRequests | null = null;

  public get isActive(): boolean {
    return !Object.isNull(this.context);
  }

  public activateAsync(context: IRuntimePartContext): Promise<void> {
    const changed: EventChannel = context.declareEvent(GitHubNames.signInChangedEvent);
    const accountsChanged: EventChannel = context.declareEvent(GitHubNames.accountsChangedEvent);
    const pullRequestsChanged: EventChannel = context.declareEvent(GitHubNames.pullRequestsChangedEvent);
    const livePullRequestsChanged: EventChannel = context.declareEvent(GitHubNames.livePullRequestsChangedEvent);
    const fetcher = (url: string, init: RequestInit): Promise<Response> => fetch(url, init);
    const api = new GitHubApi(fetcher);
    const avatars = new GitHubAvatars(fetcher, context.log);
    const accounts: GitHubAccounts = new GitHubAccounts(new GitHubDeviceFlow(fetcher, avatars), context.secrets, context.appWindows, context.log, api, (id, t) => {
      api.keepOnly(u => accounts.holds(u));
      if (id === RuntimePart.firstAccount)
        changed.publish(t.toJson());
      accountsChanged.publish(accounts.list.toJson());
      live.signInsChanged();
    }, () => accountsChanged.publish(accounts.list.toJson()));
    const references = new GitHubReferences(api, accounts);
    const live: LivePullRequests = new LivePullRequests(new GitHubEvents(fetcher), api, accounts, references, context.log,
      (connection, window, t) => pullRequestsChanged.publishTo(connection, window, t.toJson()),
      (connection, window, t) => livePullRequestsChanged.publishTo(connection, window, t.toJson()));
    const reads = new GitHubReads(api, accounts, avatars, context.log);
    const batch = new GitHubPullRequestBatch(api, accounts);
    const logs = new GitHubStepLogs(fetcher, api, accounts);
    const runActions = new GitHubRunActions(api, accounts);
    const pullRequestActions = new GitHubPullRequestActions(api, accounts);
    const methods: readonly SignInMethod[] = [
      new SignInMethod(GitHubNames.readSignInMethod, t => accounts.signInOf(t).current),
      new SignInMethod(GitHubNames.startSignInMethod, t => accounts.signInOf(t).startAsync()),
      new SignInMethod(GitHubNames.cancelSignInMethod, t => accounts.signInOf(t).cancel()),
      new SignInMethod(GitHubNames.signOutMethod, t => accounts.signOutAsync(t))
    ];
    for (const method of methods) {
      context.registerMethod(method.name, {
        handleAsync: async request => (await method.run(Object.isNull(request.payload) ? RuntimePart.firstAccount : RuntimePart.read(request, AccountQuery.fromJson).account)).toJson()
      });
    }
    context.registerMethod(GitHubNames.readReferenceMethod, {
      handleAsync: async request => (await reads.readShownReferenceAsync(RuntimePart.read(request, HostReference.fromJson), request.signal))?.toJson() ?? null
    });
    context.registerMethod(GitHubNames.readRunMethod, {
      handleAsync: async request => {
        const run: HostRun | null = await reads.readRunAsync(RuntimePart.read(request, HostActivityReference.fromJson), request.signal);
        return Object.isNull(run) ? null : run.toJson();
      }
    });
    context.registerMethod(GitHubNames.readRunDetailMethod, {
      handleAsync: async request => (await reads.readRunDetailAsync(RuntimePart.read(request, HostActivityReference.fromJson), request.signal))?.toJson() ?? null
    });
    context.registerMethod(GitHubNames.readStepLogMethod, {
      handleAsync: async request => (await logs.readAsync(RuntimePart.read(request, StepLogQuery.fromJson), request.signal))?.toJson() ?? null
    });
    context.registerMethod(GitHubNames.changeRunMethod, {
      handleAsync: async request => (await runActions.sendAsync(RuntimePart.read(RuntimePart.fromWindow(request, Resources.runNotFromWindowMessage),
        RunActionRequest.fromJson), request.signal))?.toJson() ?? null
    });
    context.registerMethod(GitHubNames.readPullRequestActionsMethod, {
      handleAsync: async request => (await pullRequestActions.readAsync(RuntimePart.read(request, HostReference.fromJson), request.signal))?.toJson() ?? null
    });
    context.registerMethod(GitHubNames.changePullRequestMethod, {
      handleAsync: async request => (await pullRequestActions.sendAsync(RuntimePart.read(RuntimePart.fromWindow(request, Resources.actionNotFromWindowMessage),
        PullRequestActionRequest.fromJson), request.signal))?.toJson() ?? null
    });
    context.registerMethod(GitHubNames.readCommitMethod, {
      handleAsync: async request => {
        const commit: HostCommit | null = await reads.readCommitAsync(RuntimePart.read(request, HostActivityReference.fromJson), request.signal);
        return Object.isNull(commit) ? null : commit.toJson();
      }
    });
    context.registerMethod(GitHubNames.readBranchMethod, {
      handleAsync: async request => {
        const branch: HostBranch | null = await reads.readBranchAsync(RuntimePart.read(request, HostActivityReference.fromJson), request.signal);
        return Object.isNull(branch) ? null : branch.toJson();
      }
    });
    context.registerMethod(GitHubNames.readBranchPullRequestMethod, {
      handleAsync: async request => (await reads.readBranchPullRequestAsync(RuntimePart.read(request, BranchQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readAuthorAvatarMethod, {
      handleAsync: async request => new HostAvatar(await reads.readAuthorAvatarAsync(RuntimePart.read(request, AuthorQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readPullRequestsMethod, {
      handleAsync: async request => (await reads.readPullRequestsAsync(RuntimePart.read(request, RepositoryQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readPullRequestHeadsMethod, {
      handleAsync: async request => (await reads.readPullRequestHeadsAsync(RuntimePart.read(request, PullRequestHeadsQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readPullRequestCommitIdsMethod, {
      handleAsync: async request => (await reads.readPullRequestCommitIdsAsync(RuntimePart.read(request, HostReference.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readRepositoryOriginMethod, {
      handleAsync: async request => (await reads.readRepositoryOriginAsync(RuntimePart.read(request, RepositoryQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readPullRequestBatchMethod, {
      handleAsync: async request => (await batch.readAsync(RuntimePart.read(request, PullRequestBatchQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readReferencesMethod, {
      handleAsync: async request => (await references.readAsync(RuntimePart.read(request, HostReferenceList.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readRepositoriesMethod, {
      handleAsync: async request => (await reads.readRepositoriesAsync(RuntimePart.read(request, RepositoryListQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.searchRepositoriesMethod, {
      handleAsync: async request => (await reads.searchRepositoriesAsync(RuntimePart.read(request, RepositorySearch.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readReviewRequestsMethod, {
      handleAsync: async request => (await reads.readReviewRequestsAsync(RuntimePart.read(request, RepositoryQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readCommitCommentsMethod, {
      handleAsync: async request => (await reads.readCommitCommentsAsync(RuntimePart.read(request, CommitQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readPullRequestMethod, {
      handleAsync: async request => (await reads.readPullRequestAsync(RuntimePart.read(request, HostReference.fromJson), request.signal))?.toJson() ?? null
    });
    context.registerMethod(GitHubNames.readPullRequestThreadsMethod, {
      handleAsync: async request => (await reads.readPullRequestThreadsAsync(RuntimePart.read(request, HostReference.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.readCommitPullRequestMethod, {
      handleAsync: async request => (await reads.readCommitPullRequestAsync(RuntimePart.read(request, CommitQuery.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.createPullRequestMethod, {
      handleAsync: async request => (await reads.createPullRequestAsync(RuntimePart.read(RuntimePart.fromWindow(request, Resources.notFromWindowMessage),
        PullRequestDraft.fromJson), request.signal)).toJson()
    });
    context.registerMethod(GitHubNames.followPullRequestsMethod, {
      handleAsync: async request => {
        const { connection, window } = RuntimePart.fromWindow(request, Resources.followNotFromWindowMessage);
        return live.follow(connection, window, RuntimePart.read(request, PullRequestFollow.fromJson)).toJson();
      }
    });
    context.onClientClosed(t => live.release(t.connection, t.window));
    context.registerMethod(GitHubNames.readAccountsMethod, { handleAsync: () => Promise.resolve(accounts.list.toJson()) });
    context.registerMethod(GitHubNames.addAccountMethod, { handleAsync: async () => (await accounts.addAsync()).toJson() });
    context.registerMethod(GitHubNames.readRepositoryAccountMethod, {
      handleAsync: async request => {
        const query: RepositoryQuery = RuntimePart.read(request, RepositoryQuery.fromJson);
        return (await accounts.repositoryAccountAsync(query.host, query.path, request.signal)).toJson();
      }
    });
    context.registerMethod(GitHubNames.pickAccountMethod, {
      handleAsync: async request => {
        const picked: Promise<RepositoryAccount> = accounts.pickAsync(RuntimePart.read(request, AccountPick.fromJson), request.signal);
        live.accountsChosen();
        accountsChanged.publish(accounts.list.toJson());
        return (await picked).toJson();
      }
    });
    context.registerMethod(GitHubNames.useFolderMethod, {
      handleAsync: async request => {
        const query: FolderQuery = RuntimePart.read(RuntimePart.fromWindow(request, Resources.folderNotFromWindowMessage), FolderQuery.fromJson);
        const repositories: GitRepositories = RuntimePart.gitOf(context);
        const remote: GitRemote | null = await repositories.readRemoteAsync(query.folder, query.remote, request.signal);
        if (Object.isNull(remote) || Object.isNull(remote.host) || Object.isNull(remote.path))
          return new RepositoryAccount(null).toJson();
        accounts.useUser(remote.host, remote.path, await repositories.readRemoteUserAsync(query.folder, query.remote, request.signal));
        live.accountsChosen();
        return (await accounts.repositoryAccountAsync(remote.host, remote.path, request.signal)).toJson();
      }
    });
    context.registerMethod(GitHubNames.signInWithTokenMethod, {
      handleAsync: async request => (await accounts.connectAsync(RuntimePart.read(RuntimePart.fromWindow(request, Resources.tokenNotFromWindowMessage),
        TokenConnect.fromJson), request.signal)).toJson()
    });
    context.publishService(GitHubNames.accessService, new GitHubAccess(accounts,
      new GitHubFolderUsers(() => context.getService(GitNames.repositoriesService, GitRepositories))));
    context.publishService(GitHubNames.referencesService, new GitHubReferenceReader(reads, accounts));
    context.publishService(GitHubNames.repositoryEventsService, new GitHubRepositoryEvents(api, accounts));
    const tools = new GitHubTools(reads, accounts, () => context.getService(GitNames.repositoriesService, GitRepositories));
    this.context = context;
    this.accounts = accounts;
    this.live = live;
    this.tools = tools;
    accounts.restore();
    tools.publish(context.tools);
    return Promise.resolve();
  }

  public async deactivateAsync(): Promise<void> {
    this.tools?.dispose();
    this.tools = null;
    await this.live?.closeAsync();
    this.live = null;
    this.accounts?.dispose();
    this.accounts = null;
    this.context = null;
  }

  private static fromWindow(request: RequestContext, message: string): RequestContext {
    if (Object.isNull(request.window) || request.client !== ShellClients.mainProcess)
      throw GitHubApi.failure(FailureCode.Unauthorized, message);
    return request;
  }

  private static gitOf(context: IRuntimePartContext): GitRepositories {
    try {
      return context.getService(GitNames.repositoriesService, GitRepositories);
    }
    catch (error) {
      if (!(error instanceof ServiceAccessException))
        throw error;
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.gitMissingMessage);
    }
  }

  private static read<T>(request: RequestContext, read: (value: unknown) => T): T {
    try {
      return read(request.payload);
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      throw new MethodFailureException(new Failure(FailureCode.InvalidParams, String(error)));
    }
  }
}
