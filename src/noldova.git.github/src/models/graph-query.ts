/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";
import type { GraphValues } from "../types/graph-values.ts";
import type { GitHubRepository } from "./github-repository.ts";

export class GraphQuery {
  public static readonly branches: GraphQuery = new GraphQuery(Resources.graphBranchVariables, Resources.graphBranchSelection, "");
  public static readonly pullRequests: GraphQuery = new GraphQuery(Resources.graphNumberVariables, Resources.graphNumberSelection,
    Resources.graphPullRequestFragment);
  public static readonly items: GraphQuery = new GraphQuery(Resources.graphNumberVariables, Resources.graphItemSelection, Resources.graphItemFragments);
  public static readonly checks: GraphQuery = new GraphQuery(Resources.graphChecksVariables, Resources.graphChecksSelection, "");

  private readonly variables: ReadonlyMap<string, string>;
  private readonly selection: string;
  private readonly fragment: string;

  private constructor(variables: ReadonlyMap<string, string>, selection: string, fragment: string) {
    this.variables = variables;
    this.selection = selection;
    this.fragment = fragment;
  }

  public static aliasOf(index: number): string {
    return Resources.formatGraphName(Resources.graphAlias, index);
  }

  public static variablesOf(index: number, repository: GitHubRepository, values: GraphValues): GraphValues {
    const named: GraphValues = new Map([[Resources.ownerField, repository.owner], [Resources.nameField, repository.name], ...values]);
    return new Map([...named].map(([name, value]) => [Resources.formatGraphName(name, index), value]));
  }

  public textFor(count: number): string {
    const indexes: readonly number[] = Array.from({ length: count }, (_, index) => index);
    const declared: ReadonlyMap<string, string> = new Map([...Resources.graphRepositoryVariables, ...this.variables]);
    return Resources.formatGraphQuery(indexes.flatMap(index => [...declared].map(([name, type]) => Resources.formatGraphVariable(name, index, type))),
      indexes.map(index => Resources.formatGraphRepository(GraphQuery.aliasOf(index), index, this.selection)), this.fragment);
  }
}
