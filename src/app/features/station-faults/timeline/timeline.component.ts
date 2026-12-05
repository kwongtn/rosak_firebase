import { Component, computed, input } from "@angular/core";

import { metricTooltip } from "../../../core/methodology/methodology-render.util";
import { InfoPopover } from "../../../ui/info-popover/info-popover";
import type { FaultRules, TimelineIssue } from "../data/fault.queries";
import { EQUIPMENT_METHOD_LINK } from "../data/status-labels.util";
import { olderEntriesHidden, timelineRows } from "../data/timeline.util";
import { TimelineNoteComponent } from "../note/timeline-note.component";

/**
 * **What happened** for one issue (product spec 7.6, 9.4): an ordered list, oldest first, one item
 * per phase with its name, start, how long it lasted ("so far" for the current one) and its counts,
 * then the **Closed** line. The dots and the line joining them are decoration only. With
 * `showNotes`, riders' notes sit under their phase, below a heading that says riders wrote them,
 * whose ⓘ holds the disclaimer (spec 8.4).
 */
@Component({
  selector: "app-fault-timeline",
  imports: [InfoPopover, TimelineNoteComponent],
  template: `
    @if (noted()) {
      <div class="flex flex-wrap items-center gap-x-2 pb-3" data-testid="notes-heading">
        <h3 class="text-base font-semibold">Notes are written by riders</h3>
        <app-info-popover
          label="Rider notes"
          ariaLabel="About rider notes"
          [content]="notesInfo"
          [link]="methodologyLink"
          testId="notes-disclaimer"
        />
      </div>
    }
    @if (olderHidden()) {
      <p class="text-muted-foreground pb-3 text-sm" data-testid="notes-older">
        Notes from older reports and votes are not shown.
      </p>
    }
    <ol class="@container flex flex-col" data-testid="timeline">
      @for (row of rows(); track $index) {
        <li
          class="flex gap-3"
          data-testid="timeline-row"
          [attr.data-current]="row.current || null"
          [attr.data-closed]="row.closed || null"
          [attr.data-checked]="row.checked || null"
        >
          <!-- Narrow for its text size (200% text on a small phone): the dots give their room to
               the words. -->
          <span class="flex w-3 shrink-0 flex-col items-center @max-3xs:hidden" aria-hidden="true">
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
          <div class="flex min-w-0 flex-1 flex-col gap-0.5" [class.pb-4]="!$last">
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
            @if (showNotes() && row.notes.length > 0) {
              <ul class="flex flex-col gap-3 pt-2" data-testid="timeline-notes">
                @for (entry of row.notes; track entry.id) {
                  <li><app-timeline-note [entry]="entry" [now]="now()" /></li>
                }
              </ul>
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
  readonly showNotes = input(false);

  protected readonly notesInfo = metricTooltip("equipment.notes");
  protected readonly methodologyLink = EQUIPMENT_METHOD_LINK;
  protected readonly rows = computed(() => timelineRows(this.issue(), this.now(), this.rules()));
  protected readonly noted = computed(
    () => this.showNotes() && this.rows().some((row) => row.notes.length > 0),
  );
  protected readonly olderHidden = computed(
    () => this.showNotes() && olderEntriesHidden(this.issue()),
  );
}
