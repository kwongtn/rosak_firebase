import { Component, computed } from "@angular/core";
import { publicDocResource } from "../../core/firestore/public-doc";
import { HlmBadge } from "../../ui/badge/badge";
import { HlmButton } from "../../ui/button/button";
import { HlmSkeleton } from "../../ui/skeleton/skeleton";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { PublicGdprDocument } from "./data/gdpr.model";

/**
 * /gdpr — ported from compliance/gdpr.component.ts: content is entirely Firestore-driven
 * (`public/gdpr`, admin-edited), read once over the Firestore REST API like /about's
 * `public/about`, so the server renders the text for crawlers and privacy reviewers.
 *
 * The old app's per-item collapse state (`isCollapsed`, toggled through ng-zorro's
 * `nz-collapse-panel`) isn't ported: a native `<details>` already tracks its own open/closed
 * state without any component-side bookkeeping, so there's nothing here to replicate — this
 * matches the plain `<details>`/`<summary>` accordion pattern already used elsewhere in this app
 * (e.g. the tracker's layer checklist) instead of reaching for a dedicated accordion primitive.
 */
@Component({
  selector: "app-gdpr",
  imports: [HlmBadge, HlmButton, HlmSkeleton, AppNavComponent, AppFooterComponent],
  templateUrl: "./gdpr.page.html",
})
export class GdprPage {
  private readonly doc = publicDocResource<PublicGdprDocument>("gdpr");
  protected readonly isLoading = this.doc.isLoading;
  protected readonly isError = this.doc.isError;

  protected readonly definition = computed(() => this.doc.data()?.definition ?? "");
  protected readonly intro = computed(() => this.doc.data()?.intro ?? "");
  protected readonly details = computed(() => this.doc.data()?.details ?? []);

  protected retry(): void {
    this.doc.retry();
  }
}
