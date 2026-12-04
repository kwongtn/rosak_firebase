import { Component, signal } from "@angular/core";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucidePhone, lucideTriangleAlert } from "@ng-icons/lucide";

import { HlmButton } from "../../../ui/button/button";

let nextId = 0;

/**
 * **Trapped in a lift?** (product spec 7.13): a disclosure beside the "Lifts" heading and at the top
 * of every lift report sheet. English only until a native speaker has reviewed the Malay draft. The
 * wording still needs the owner's safety review before release.
 *
 * The host is `display: contents`, so in a wrapping flex row the button sits beside the heading and
 * the opened text takes a line of its own underneath.
 */
@Component({
  selector: "app-trapped-in-lift",
  imports: [NgIcon, HlmButton],
  providers: [provideIcons({ lucidePhone, lucideTriangleAlert })],
  host: { class: "contents" },
  template: `
    <button
      type="button"
      class="text-destructive focus-visible:ring-ring inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-base font-semibold underline underline-offset-4 outline-none focus-visible:ring-3"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="panelId"
      (click)="open.set(!open())"
      data-testid="trapped-toggle"
    >
      <ng-icon name="lucideTriangleAlert" class="size-4 shrink-0" aria-hidden="true" />
      Trapped in a lift?
    </button>
    <div
      [id]="panelId"
      [hidden]="!open()"
      class="border-destructive bg-background w-full basis-full rounded-lg border-2 p-3 text-base"
      data-testid="trapped-panel"
    >
      <p>
        Press the alarm button or use the intercom. Stay inside. Do not force the doors or try to
        climb out. If no one answers, or someone is hurt or unwell, call <strong>999</strong>.
      </p>
      <a
        hlmBtn
        size="xl"
        variant="destructive"
        href="tel:999"
        class="my-3"
        data-testid="trapped-call"
      >
        <ng-icon name="lucidePhone" class="size-4" aria-hidden="true" />
        Call 999
      </a>
      <p>
        If you cannot make a voice call and have already registered for the SaveME 999 app, use it.
        This site is not monitored: reporting here does not call for help.
      </p>
    </div>
  `,
})
export class TrappedInLiftComponent {
  protected readonly open = signal(false);
  protected readonly panelId = `trapped-in-lift-${nextId++}`;
}
