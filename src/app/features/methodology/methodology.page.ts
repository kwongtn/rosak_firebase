import { Component, computed, inject } from "@angular/core";
import { Meta } from "@angular/platform-browser";
import { graphqlResource } from "../../core/graphql/graphql-client";
import { assetRuleTokens } from "../../core/methodology/asset-rule-tokens.util";
import {
  ASSET_RULES_QUERY,
  type AssetRulesQueryData,
} from "../../core/methodology/asset-rules.queries";
import { METHODOLOGY_SECTIONS } from "../../core/methodology/methodology.content";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { DisclaimerNote } from "../../ui/disclaimer-note/disclaimer-note";
import { RetryBannerComponent } from "../../ui/retry-banner/retry-banner.component";
import { MethodologySectionComponent } from "./methodology-section.component";

/**
 * One paragraph for crawlers and link previews. Deliberately names the mechanisms, never a
 * number — every figure on the page is owned by a sibling spec and resolved from the registry.
 */
const META_DESCRIPTION =
  "How MLPTF counts what it publishes: where each datum comes from, how reliability, line " +
  "status, disruption episodes, rider sightings, lift and escalator reports and arrivals are " +
  "derived, the moderation rules behind community reports, and what these community estimates " +
  "cannot tell you.";

/**
 * `/methodology` — the public "How this is counted" page. A code-first registry
 * (`core/methodology/`) feeds both this page and every `InfoPopover`, so the full method and the
 * tooltip cannot drift apart.
 *
 * Every section is rendered from `METHODOLOGY_SECTIONS` and is `inProgress` until its owning
 * spec's code lands. The lift and escalator section has landed: it reads the backend's thresholds
 * (`ASSET_RULES_QUERY`, anonymous, so the server render holds them) and lists each rule with its
 * numbers, never a number of its own. The page is `RenderMode.Server` (see app.routes.server.ts): it
 * must be indexable and the sources section will gain DATA_PROVENANCE.md's public `dataSources`
 * fetch — until that query lands the section renders the in-progress state, never a hardcoded
 * license string.
 */
@Component({
  selector: "app-methodology",
  imports: [
    AppFooterComponent,
    AppNavComponent,
    DisclaimerNote,
    MethodologySectionComponent,
    RetryBannerComponent,
  ],
  templateUrl: "./methodology.page.html",
})
export class MethodologyPage {
  protected readonly sections = METHODOLOGY_SECTIONS;

  protected readonly rules = graphqlResource<AssetRulesQueryData>(() => ({
    query: ASSET_RULES_QUERY,
  }));

  /** The `{{assetRules.*}}` values once the backend has answered, else null. */
  protected readonly assetValues = computed(() => {
    const rules = this.rules.data()?.assetRules;
    return rules ? assetRuleTokens(rules) : null;
  });

  constructor() {
    inject(Meta).updateTag({ name: "description", content: META_DESCRIPTION });
  }
}
