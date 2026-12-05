import { Component, computed, inject, input } from "@angular/core";
import { RouterLink } from "@angular/router";
import { AuthService } from "../../core/auth/auth.service";
import { METRIC_DOCS, type MethodologySection } from "../../core/methodology/methodology.content";
import {
  isReviewStale,
  methodologyTokenValues,
  renderMethodologyCopy,
} from "../../core/methodology/methodology-render.util";
import { HlmBadge } from "../../ui/badge/badge";
import { InfoPopover, type InfoPopoverLink } from "../../ui/info-popover/info-popover";

/** One metric row: the registry entry's identity plus its already-token-rendered definition. */
interface MetricRow {
  id: string;
  title: string;
  content: string;
  lastReviewed: string;
  stale: boolean;
}

/**
 * One anchored block of `/methodology`: heading, "Last reviewed" date, owning-route link,
 * the in-progress state while the owning spec's code has not landed, and the registry metrics
 * that belong to it, each with its own review date. A section still waiting shows each metric as a
 * popover; a landed one lists every definition in full. A section whose numbers are the backend's
 * (`backendValues`) lists nothing until `values` has them, and the page projects why below.
 * An admin sees a "Needs review" pill beside a date older than `STALE_REVIEW_MONTHS` (section or
 * metric): it is an editorial to-do, not copy for riders.
 *
 * Every string comes from `METHODOLOGY_SECTIONS` / `METRIC_DOCS` through
 * `renderMethodologyCopy()` — nothing here is typed inline, so the popover a rider opens on a
 * metric and this page can never disagree (METHODOLOGY_DOCS.md §6).
 */
@Component({
  selector: "app-methodology-section",
  imports: [HlmBadge, InfoPopover, RouterLink],
  template: `
    <section [id]="section().id" class="flex scroll-mt-24 flex-col gap-3">
      <div class="flex flex-col gap-0.5">
        <h2 class="text-lg font-semibold">{{ section().title }}</h2>
        <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
          {{ _lastReviewed() }}
          @if (_stale()) {
            <span hlmBadge variant="warning" data-testid="needs-review">Needs review</span>
          }
        </p>
      </div>

      <p class="text-sm">{{ _body() }}</p>

      @if (section().inProgress) {
        <p
          data-testid="in-progress"
          class="border-border/60 bg-muted/40 text-muted-foreground rounded-lg border p-3 text-xs leading-relaxed"
        >
          This section is still in progress — its rule is owned by {{ section().sourceSpec }} and
          will render here once that spec's code lands.
        </p>
      }

      @if (section().ownerRoute; as route) {
        <a [routerLink]="route" class="text-primary text-xs underline-offset-4 hover:underline"
          >See this on the site</a
        >
      } @else if (section().inProgress) {
        <p class="text-muted-foreground text-xs">{{ section().sourceSpec }}</p>
      }

      @if (_metrics().length > 0 && !section().inProgress) {
        <dl class="flex flex-col gap-4">
          @for (metric of _metrics(); track metric.id) {
            <div class="flex flex-col gap-1">
              <dt class="text-sm font-semibold">{{ metric.title }}</dt>
              <dd class="text-sm">{{ metric.content }}</dd>
              <dd class="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                <span data-testid="metric-reviewed">Reviewed {{ metric.lastReviewed }}</span>
                @if (metric.stale) {
                  <span hlmBadge variant="warning" data-testid="needs-review">Needs review</span>
                }
              </dd>
            </div>
          }
        </dl>
      } @else if (_metrics().length > 0) {
        <ul class="flex flex-col gap-1.5">
          @for (metric of _metrics(); track metric.id) {
            <li class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <app-info-popover [label]="metric.title" [content]="metric.content" [link]="_link()">
                <span class="text-sm">{{ metric.title }}</span>
              </app-info-popover>
              <span class="text-muted-foreground text-xs" data-testid="metric-reviewed">
                Reviewed {{ metric.lastReviewed }}
              </span>
              @if (metric.stale) {
                <span hlmBadge variant="warning" data-testid="needs-review">Needs review</span>
              }
            </li>
          }
        </ul>
      }

      <ng-content />
    </section>
  `,
})
export class MethodologySectionComponent {
  /** The registry section this block renders; the anchor id is its `id`. */
  readonly section = input.required<MethodologySection>();

  /** The backend's token values, for a `backendValues` section; null until they have loaded. */
  readonly values = input<Record<string, string> | null>(null);

  protected readonly _body = computed(() => renderMethodologyCopy(this.section().body));

  /** Built as a template so a token in `lastReviewed` would resolve too, and so a raw `{{` can
   * never survive to the DOM. */
  protected readonly _lastReviewed = computed(() =>
    renderMethodologyCopy(`Last reviewed ${this.section().lastReviewed}`),
  );

  private readonly isAdmin = inject(AuthService).isAdmin;

  protected readonly _stale = computed(
    () => this.isAdmin() && isReviewStale(this.section().lastReviewed),
  );

  protected readonly _metrics = computed<MetricRow[]>(() => {
    const section = this.section();
    const backend = section.backendValues ? this.values() : {};
    if (!backend) return [];
    const tokens = { ...methodologyTokenValues(), ...backend };
    return METRIC_DOCS.filter((doc) => doc.sectionId === section.id).map((doc) => ({
      id: doc.id,
      title: doc.title,
      content: renderMethodologyCopy(doc.definition, tokens),
      lastReviewed: doc.lastReviewed,
      stale: this.isAdmin() && isReviewStale(doc.lastReviewed),
    }));
  });

  /** Every metric's popover points back at this section's anchor on the full method. */
  protected readonly _link = computed<InfoPopoverLink>(() => ({
    text: "How this is counted",
    routerLink: "/methodology",
    fragment: this.section().id,
  }));
}
