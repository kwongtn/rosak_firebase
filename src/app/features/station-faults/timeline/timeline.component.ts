import { Component, computed, input } from "@angular/core";

import type { FaultRules, TimelineIssue } from "../data/fault.queries";
import { timelineRows } from "../data/timeline.util";

/**
 * **What happened** for one issue (product spec 7.6, 9.4): an ordered list, oldest first, one item
 * per phase with its name, start, how long it lasted ("so far" for the current one) and its counts,
 * then the **Closed** line. The dots and the line joining them are decoration only.
 */
@Component({
  selector: "app-fault-timeline",
  template: `
    <ol class="flex flex-col" data-testid="timeline">
      @for (row of rows(); track $index) {
        <li
          class="flex gap-3"
          data-testid="timeline-row"
          [attr.data-current]="row.current || null"
          [attr.data-closed]="row.closed || null"
          [attr.data-checked]="row.checked || null"
        >
          <span class="flex w-3 shrink-0 flex-col items-center" aria-hidden="true">
            <!-- Green only for a moderator's check, as the state's green is CHECKED_WORKING only. -->
            <span
              class="border-foreground mt-1.5 size-3 shrink-0 rounded-full border-2"
              [class.bg-foreground]="row.current"
              [class.border-muted-foreground]="row.closed && !row.checked"
              [class.bg-muted-foreground]="row.closed && !row.checked"
              [class.border-success]="row.checked"
              [class.bg-success]="row.checked"
            ></span>
            @if (!$last) {
              <span class="bg-border mt-1 w-0.5 flex-1"></span>
            }
          </span>
          <div class="flex min-w-0 flex-col gap-0.5" [class.pb-4]="!$last">
            <p
              class="text-base font-medium"
              [class.text-success-foreground]="row.checked"
              data-testid="timeline-title"
            >
              {{ row.title }}
            </p>
            @if (row.detail) {
              <p class="text-muted-foreground text-sm" data-testid="timeline-detail">
                {{ row.detail }}
              </p>
            }
          </div>
        </li>
      }
    </ol>
  `,
})
export class TimelineComponent {
  readonly issue = input.required<TimelineIssue>();
  /** Epoch ms of the minute tick: the current phase's "so far" follows it. */
  readonly now = input.required<number>();
  readonly rules = input<Pick<FaultRules, "quietCloseHours"> | null>(null);

  protected readonly rows = computed(() => timelineRows(this.issue(), this.now(), this.rules()));
}
