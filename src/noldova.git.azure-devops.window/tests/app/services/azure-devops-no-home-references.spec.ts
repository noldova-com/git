/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal } from "@angular/core";
import type { LinkReference } from "@noldova/ui.components.angular";
import { describe, expect, it, vi } from "vitest";

import { AzureDevOpsNoHomeReferences } from "../../../src/app/services/azure-devops-no-home-references.ts";
import { AzureDevOpsReferenceSource } from "../../../src/app/services/azure-devops-reference-source.ts";
import { ReferenceContext } from "../../fixtures/reference-context.fixture.ts";

describe("AzureDevOpsNoHomeReferences", () => {
  it("asks the source for a link's item without its card's action, and finds in text only what the source finds with no organization", () => {
    const context = new ReferenceContext();
    const source = AzureDevOpsReferenceSource.register(context);
    const answer = signal<LinkReference | null>(null);
    const asked = vi.spyOn(source, "findWithoutAction").mockReturnValue(answer);
    const references = new AzureDevOpsNoHomeReferences(source);

    const found = references.find("https://dev.azure.com/fabrikam/web/_workitems/edit/42");
    const matches = references.findText("Fixes AB#42 and #7, see https://dev.azure.com/fabrikam/web/_workitems/edit/5.");
    AzureDevOpsReferenceSource.release(context);

    expect([found === answer, asked.mock.calls, matches]).toEqual([true, [["https://dev.azure.com/fabrikam/web/_workitems/edit/42"]],
      source.findText("Fixes AB#42 and #7, see https://dev.azure.com/fabrikam/web/_workitems/edit/5.")]);
  });
});
