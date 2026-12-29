/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class Resources {
  public static readonly accessMember: string = "access";
  public static readonly referencesMember: string = "references";
  public static readonly repositoryEventsMember: string = "repositoryEvents";
  public static readonly gitHubHost: string = "github.com";

  public static formatManageAccessUrl(clientId: string): string {
    return `https://github.com/settings/connections/applications/${clientId}`;
  }
}
