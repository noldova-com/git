/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type IToolDescriptor, type IToolHandler, type ToolCall, ToolContent, ToolResult, ToolRisk } from "@noldova/desktop.runtime";
import { BranchPullRequest, BranchQuery } from "@noldova/git.hosting.protocol";
import { GitHubNames } from "@noldova/git.github.protocol";
import type { GitRepositories } from "@noldova/git.protocol";

import type { IGitHubTokens } from "../interfaces/i-github-tokens.ts";
import { Resources } from "../resources.ts";
import type { GitHubReads } from "../services/github-reads.ts";
import { BoundRepository } from "./bound-repository.ts";
import { GitHubToolFailures } from "./github-tool-failures.ts";

export class GitHubPrChecksTool implements IToolHandler {
  private readonly reads: GitHubReads;
  private readonly tokens: IGitHubTokens;
  private readonly repositories: () => GitRepositories;

  public readonly descriptor: IToolDescriptor = {
    name: GitHubNames.prChecksTool,
    title: Resources.prChecksToolTitle,
    description: Resources.prChecksToolDescription,
    inputSchema: { type: Resources.objectType, properties: {}, additionalProperties: false },
    hints: { isReadOnly: true, isDestructive: false, isOpenWorld: true },
    risk: { default: ToolRisk.Low, maximum: ToolRisk.Low },
    deadline: { default: Resources.readToolDeadline, maximum: Resources.readToolMaximumDeadline }
  };

  public constructor(reads: GitHubReads, tokens: IGitHubTokens, repositories: () => GitRepositories) {
    this.reads = reads;
    this.tokens = tokens;
    this.repositories = repositories;
  }

  public async handleAsync(call: ToolCall): Promise<ToolResult> {
    const repository: BoundRepository = await BoundRepository.readAsync(call, this.repositories);
    if (this.tokens.signedIn.length === 0)
      throw GitHubToolFailures.signedOut(this.tokens);
    let answer: BranchPullRequest;
    try {
      answer = await this.reads.readBranchPullRequestAsync(new BranchQuery(repository.host, repository.path, repository.branch, repository.headCommit),
        call.signal, repository.user);
    } catch (error) {
      throw GitHubToolFailures.fromGitHub(error, this.tokens);
    }
    if (this.tokens.signedIn.length === 0)
      throw GitHubToolFailures.signedOut(this.tokens);
    return new ToolResult([ToolContent.fromText(JSON.stringify(answer.toJson()), Resources.gitHubOrigin)]);
  }
}
