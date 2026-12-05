import { Component, computed, inject, input } from "@angular/core";
import { NgIcon, provideIcons } from "@ng-icons/core";
import {
  lucideCircleCheck,
  lucideCircleDashed,
  lucideCircleQuestionMark,
  lucideInfo,
  lucideOctagonX,
  lucideTriangleAlert,
  lucideWrench,
} from "@ng-icons/lucide";

import { badgeVariants, type BadgeVariants } from "../../../ui/badge/badge";
import { hlm } from "../../../ui/utils/hlm";
import { FaultActionsService } from "../data/fault-actions.service";
import type { UnitStatus } from "../data/fault.queries";
import {
  openIssue,
  statusLabel,
  type StatusIcon,
  type StatusTone,
} from "../data/status-labels.util";

const ICON: Readonly<Record<StatusIcon, string>> = {
  wrench: "lucideWrench",
  question: "lucideCircleQuestionMark",
  warning: "lucideTriangleAlert",
  octagon: "lucideOctagonX",
  tick: "lucideCircleCheck",
  dashed: "lucideCircleDashed",
  info: "lucideInfo",
};

const TONE: Readonly<Record<StatusTone, BadgeVariants["variant"]>> = {
  red: "destructive",
  amber: "warning",
  green: "success",
  grey: "neutral",
};

/** A unit's state in words, icon and colour together (spec 9.1, 9.4), at 16px. */
@Component({
  selector: "app-unit-state",
  imports: [NgIcon],
  providers: [
    provideIcons({
      lucideCircleCheck,
      lucideCircleDashed,
      lucideCircleQuestionMark,
      lucideInfo,
      lucideOctagonX,
      lucideTriangleAlert,
      lucideWrench,
    }),
  ],
  // A size container, so the badge can tell a narrow card at large text from a wide one.
  host: { class: "@container flex w-full" },
  template: `
    <!-- A span, so the state can sit inside the sheet's unit buttons. The words go under the icon
         where the longest does not fit beside it, and break only if it fits no line at all. -->
    <span [class]="stateClass()" data-testid="unit-state" [attr.data-tone]="label().tone">
      <ng-icon [name]="icon()" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span class="max-w-full grow basis-0 break-words">{{ label().text }}</span>
    </span>
  `,
})
export class UnitStateComponent {
  readonly unit = input.required<UnitStatus>();

  private readonly actions = inject(FaultActionsService);

  protected readonly label = computed(() => {
    const unit = this.unit();
    const issue = openIssue(unit);
    const problem = issue
      ? this.actions
          .classes()
          .find((c) => c.code === unit.asset.assetType)
          ?.problems.find((p) => p.code === issue.problem)?.label
      : undefined;
    return statusLabel(unit, this.actions.now(), problem);
  });
  protected readonly icon = computed(() => ICON[this.label().icon]);
  protected readonly stateClass = computed(() =>
    hlm(
      badgeVariants({ variant: TONE[this.label().tone] }),
      // The badge never leaves its card: at 200% text it shrinks and wraps between words. Under
      // 7rem (a card at 320px with 200% text) it also takes the card's side padding (`p-3` on
      // every card that holds it), so "maintenance" fits.
      "min-w-0 shrink flex-wrap items-start justify-start gap-x-2 gap-y-1 rounded-md px-2 py-1 text-base whitespace-normal @max-[7rem]:-mx-3 @max-[7rem]:px-0.5",
    ),
  );
}
