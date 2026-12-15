/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonException } from "@noldova/context.json";
import { Failure, FailureCode } from "@noldova/desktop.protocol";
import { type EventChannel, type IRuntimePartContext, MethodFailureException, type RequestContext } from "@noldova/desktop.runtime";
import { GitHubNames } from "@noldova/git.github.protocol";
import { type HostSignIn, HostingProtocolException, RepositoryQuery, SignInState } from "@noldova/git.hosting.protocol";

import type { IRelaySockets } from "../interfaces/i-relay-sockets.ts";
import type { IRelayTimers } from "../interfaces/i-relay-timers.ts";
import type { IRepositoryIds } from "../interfaces/i-repository-ids.ts";
import type { EventsOptions } from "../models/events-options.ts";
import { Resources } from "../resources.ts";
import { GitHubApi } from "./github-api.ts";
import type { GitHubDeviceFlow } from "./github-device-flow.ts";
import { GitHubEventsRelay } from "./github-events-relay.ts";
import type { GitHubReads } from "./github-reads.ts";
import { GitHubSignIn } from "./github-sign-in.ts";
import { RelayPublisher } from "./relay-publisher.ts";
import { RelayWatches } from "./relay-watches.ts";
import { SignInEventsToken } from "./sign-in-events-token.ts";

export class GitHubEvents {
  private readonly options: EventsOptions;
  private readonly signInChanged: EventChannel;
  private readonly signIn: GitHubSignIn;
  private readonly publisher: RelayPublisher;
  private readonly relay: GitHubEventsRelay;
  private readonly watches: RelayWatches = new RelayWatches();
  private isSignedIn: boolean = false;

  public constructor(context: IRuntimePartContext, options: EventsOptions, flow: GitHubDeviceFlow, reads: GitHubReads, ids: IRepositoryIds,
    sockets: IRelaySockets, timers: IRelayTimers) {
    this.options = options;
    this.signInChanged = context.declareEvent(GitHubNames.eventsSignInChangedEvent);
    this.publisher = new RelayPublisher(context.declareEvent(GitHubNames.eventsNoticedEvent), context.declareEvent(GitHubNames.eventsChangedEvent),
      reads);
    this.signIn = new GitHubSignIn(flow, context.secrets, context.appWindows, context.log, t => this.changed(t), Resources.eventsSignInSecret);
    this.relay = new GitHubEventsRelay(options.relayAddress, sockets, new SignInEventsToken(this.signIn), ids, timers, this.publisher,
      t => context.log.write(t));
    context.registerMethod(GitHubNames.readEventsSignInMethod, { handleAsync: () => Promise.resolve(this.options.isOn ? this.signIn.current.toJson() : null) });
    context.registerMethod(GitHubNames.readEventsStateMethod, { handleAsync: () => Promise.resolve(this.options.isOn ? this.publisher.state.toJson() : null) });
    context.registerMethod(GitHubNames.startEventsSignInMethod, { handleAsync: async () => (await this.onSignIn().startAsync()).toJson() });
    context.registerMethod(GitHubNames.cancelEventsSignInMethod, { handleAsync: () => Promise.resolve(this.onSignIn().cancel().toJson()) });
    context.registerMethod(GitHubNames.signOutEventsMethod, { handleAsync: async () => (await this.onSignIn().signOutAsync()).toJson() });
    context.registerMethod(GitHubNames.watchEventsMethod, { handleAsync: request => Promise.resolve(this.watch(request)) });
    context.registerMethod(GitHubNames.unwatchEventsMethod, { handleAsync: request => Promise.resolve(this.unwatch(request)) });
    context.onClientClosed(closure => {
      for (const path of this.watches.removeClient(closure.connection, closure.window))
        this.relay.unwatch(path);
    });
  }

  public async restoreAsync(): Promise<void> {
    if (this.options.isOn)
      await this.signIn.restoreAsync();
  }

  public accountsChanged(): void {
    this.relay.lookAgain();
  }

  public dispose(): void {
    this.relay.stop();
    this.signIn.dispose();
  }

  private changed(signIn: HostSignIn): void {
    this.signInChanged.publish(signIn.toJson());
    const isSignedIn: boolean = signIn.state === SignInState.SignedIn;
    if (isSignedIn === this.isSignedIn)
      return;
    this.isSignedIn = isSignedIn;
    this.relay.restart();
    if (!isSignedIn)
      this.publisher.signedOut();
  }

  private onSignIn(): GitHubSignIn {
    if (!this.options.isOn)
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.eventsOffMessage);
    return this.signIn;
  }

  private watch(request: RequestContext): null {
    const query: RepositoryQuery = GitHubEvents.read(request);
    if (this.options.isOn && query.host === Resources.host) {
      this.watches.add(request.connection, request.window, query.path);
      this.relay.watch(query.path);
    }
    return null;
  }

  private unwatch(request: RequestContext): null {
    const query: RepositoryQuery = GitHubEvents.read(request);
    if (this.watches.remove(request.connection, request.window, query.path))
      this.relay.unwatch(query.path);
    return null;
  }

  private static read(request: RequestContext): RepositoryQuery {
    try {
      return RepositoryQuery.fromJson(request.payload);
    }
    catch (error) {
      if (!(error instanceof JsonException || error instanceof HostingProtocolException))
        throw error;
      throw new MethodFailureException(new Failure(FailureCode.InvalidParams, String(error)));
    }
  }
}
