import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideChevronDown, lucideUndo2 } from "@ng-icons/lucide";

import { injectIsBrowser } from "../../../core/composables/is-browser";
import { GraphQLClient } from "../../../core/graphql/graphql-client";
import { OsmCredit, fromOsm } from "../../../domain-ui/osm-credit/osm-credit";
import { HlmButton } from "../../../ui/button/button";
import { HlmSheet, HlmSheetBody, HlmSheetHeader, HlmSheetTitle } from "../../../ui/sheet/sheet";
import { AddUnitStepComponent } from "../add-unit/add-unit-step.component";
import {
  checkLabelSeen,
  emptyAddUnit,
  listedPlaces,
  type AddUnitForm,
} from "../data/add-unit.util";
import {
  FaultActionsService,
  type ReportExtra,
  type SendDraft,
} from "../data/fault-actions.service";
import { FaultSheetService } from "../data/fault-sheet.service";
import {
  SIMILAR_UNITS_QUERY,
  type AssetReportResult,
  type NewUnitInput,
  type SimilarUnitsQueryData,
  type UnitStatus,
} from "../data/fault.queries";
import { draftKey } from "../data/note-drafts";
import { operatorsFor } from "../data/operator-contacts";
import { NEW_UNIT_KEY } from "../data/pending-send.util";
import {
  FAULT_TEXT,
  classLabel,
  classWord,
  classedName,
  hasProblem,
  isLift,
  openIssue,
  spokenUnit,
  twinIds,
  unitName,
} from "../data/status-labels.util";
import { AddNoteComponent } from "../note/add-note.component";
import { NoteFieldComponent } from "../note/note-field.component";
import { OperatorContactComponent } from "../operator-contact/operator-contact.component";
import { PlateNumberFieldComponent } from "../plate-number/plate-number-field.component";
import { SendStatusComponent } from "../send-status/send-status.component";
import { TrappedInLiftComponent } from "../trapped/trapped-in-lift.component";
import { UnitRowComponent } from "../unit-row/unit-row.component";
import { UnitStateComponent } from "../unit-state/unit-state.component";

type Step =
  | { kind: "pick" }
  | { kind: "unit"; assetId: string }
  | { kind: "add" }
  | { kind: "similar"; candidates: UnitStatus[]; input: NewUnitInput; extra: ReportExtra }
  | {
      kind: "sent";
      unitKey: string;
      lineId: string | null;
      unitText: string;
      entryId: string | null;
    };

const SIMILAR_TIMEOUT_MS = 20_000;

/**
 * The station's report sheet (spec 7.2, 9.2): a bottom sheet on phones, a side panel from 640px.
 *
 * - **Which one?** lists every unit with its state, then **Not in this list**.
 * - A chosen unit: its row (the vote buttons when an issue is open), and for a unit with no open
 *   issue the report itself: a lift needs nothing more ("Send: not working"); an escalator names its
 *   problem. While notes are on, a note can go with it, here or after sending (**Sent**).
 * - **Not in this list**: the add-unit form; then **Is it this one?** when listed units may match.
 * - **Sent**: what the server said, the operator to tell, **Undo** and **Done**.
 *
 * Every lift sheet carries **Trapped in a lift?**. Each step's heading takes focus as it appears, so
 * a screen reader hears where it is. Every open starts again from where it was opened.
 */
@Component({
  selector: "app-fault-report-sheet",
  imports: [
    NgIcon,
    HlmButton,
    HlmSheet,
    HlmSheetBody,
    HlmSheetHeader,
    HlmSheetTitle,
    AddNoteComponent,
    AddUnitStepComponent,
    NoteFieldComponent,
    OperatorContactComponent,
    PlateNumberFieldComponent,
    SendStatusComponent,
    TrappedInLiftComponent,
    UnitRowComponent,
    UnitStateComponent,
    OsmCredit,
  ],
  providers: [provideIcons({ lucideChevronDown, lucideUndo2 })],
  template: `
    <hlm-sheet
      data-testid="fault-sheet"
      [open]="sheet.isOpen()"
      (openChange)="sheet.setOpen($event)"
      [side]="isDesktop() ? 'right' : 'bottom'"
    >
      <div hlmSheetHeader>
        <h2
          #heading
          hlmSheetTitle
          cdkFocusInitial
          tabindex="-1"
          class="text-lg font-semibold outline-none"
          data-testid="fault-sheet-title"
        >
          {{ title() }}
        </h2>
      </div>
      <div hlmSheetBody>
        <div class="flex flex-col gap-5">
          @if (showTrapped()) {
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
              <app-trapped-in-lift />
            </div>
          }

          @switch (step().kind) {
            @case ("pick") {
              <div class="flex flex-col gap-3" data-testid="sheet-pick">
                <h3 class="text-base font-semibold">Which one?</h3>
                <ul class="flex flex-col gap-2">
                  @for (unit of pickList(); track unit.asset.id) {
                    <li>
                      <button
                        type="button"
                        class="border-border hover:bg-accent focus-visible:ring-ring flex min-h-11 w-full flex-col items-start gap-1.5 rounded-lg border p-3 text-left outline-none focus-visible:ring-3"
                        (click)="go({ kind: 'unit', assetId: unit.asset.id })"
                        data-testid="sheet-pick-unit"
                        [attr.data-unit]="unit.asset.id"
                      >
                        <span class="text-base font-semibold">
                          @if (kindWord(unit); as word) {
                            <span class="text-muted-foreground font-normal">{{ word }} · </span>
                          }
                          {{ name(unit) }}
                        </span>
                        @if (twins().has(unit.asset.id) && unit.asset.longDescription) {
                          <span
                            class="text-muted-foreground text-sm"
                            data-testid="sheet-pick-hint"
                            >{{ unit.asset.longDescription }}</span
                          >
                        }
                        <app-unit-state [unit]="unit" />
                      </button>
                    </li>
                  }
                </ul>
                <button
                  hlmBtn
                  size="xl"
                  variant="outline"
                  class="self-start"
                  (click)="go({ kind: 'add' })"
                  data-testid="sheet-not-listed"
                >
                  Not in this list
                </button>
              </div>
            }

            @case ("unit") {
              @if (chosen(); as unit) {
                <div class="flex flex-col gap-4" data-testid="sheet-unit">
                  <app-unit-row
                    [unit]="unit"
                    [inSheet]="true"
                    [showClass]="true"
                    [showHint]="true"
                    (sent)="onRowSent(unit, $event)"
                  />
                  @if (showReportForm()) {
                    @if (problems().length > 1) {
                      <fieldset
                        [attr.aria-describedby]="
                          problemError() ? 'fault-sheet-problem-error' : null
                        "
                      >
                        <legend class="mb-2 text-base font-medium">What is wrong with it?</legend>
                        @if (problemError()) {
                          <p
                            id="fault-sheet-problem-error"
                            class="text-destructive mb-2 text-sm font-medium"
                          >
                            {{ problemError() }}
                          </p>
                        }
                        <div class="flex flex-wrap gap-3" #problemChoices>
                          @for (problem of problems(); track problem.code) {
                            <label
                              class="border-input has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-ring has-focus-visible:ring-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-base"
                            >
                              <input
                                type="radio"
                                class="accent-primary size-4 shrink-0"
                                name="fault-sheet-problem"
                                [value]="problem.code"
                                [checked]="problem.code === chosenProblem()"
                                (change)="chooseProblem(problem.code)"
                                data-testid="sheet-problem"
                              />
                              {{ problem.label }}
                            </label>
                          }
                        </div>
                      </fieldset>
                    } @else {
                      <p class="text-base" data-testid="sheet-lift-only">{{ fault.liftOnly }}</p>
                    }
                    @if (!unit.asset.officialid) {
                      <div class="flex flex-col gap-4">
                        <button
                          type="button"
                          hlmBtn
                          variant="ghost"
                          size="xl"
                          class="self-start"
                          [attr.aria-expanded]="moreOpen()"
                          aria-controls="fault-sheet-more"
                          (click)="moreOpen.set(!moreOpen())"
                          data-testid="sheet-more-toggle"
                        >
                          More details
                          <ng-icon
                            name="lucideChevronDown"
                            class="size-4 motion-safe:transition-transform"
                            [class.rotate-180]="moreOpen()"
                            aria-hidden="true"
                          />
                        </button>
                        <div id="fault-sheet-more" [hidden]="!moreOpen()">
                          <app-plate-number-field
                            fieldId="fault-sheet-plate"
                            [(value)]="plate"
                            [error]="plateError()"
                          />
                        </div>
                      </div>
                    }
                    @if (actions.notesOpen()) {
                      <app-note-field
                        fieldId="fault-sheet-note"
                        [label]="fault.noteLabel"
                        [hint]="fault.noteHint"
                        [max]="actions.noteMax()"
                        [value]="reportNote(unit.asset.id)"
                        (valueChange)="typeReportNote(unit.asset.id, $event)"
                      />
                    }
                    <button
                      hlmBtn
                      size="xl"
                      class="w-full aria-disabled:opacity-50 sm:w-auto sm:self-start"
                      [attr.aria-disabled]="unitBusy(unit) || null"
                      (click)="sendUnit(unit)"
                      data-testid="sheet-send"
                    >
                      {{ sendLabel(unit) }}
                    </button>
                    @if (actions.notesOpen() && actions.noteHeld(unit.asset.id)) {
                      <button
                        hlmBtn
                        size="xl"
                        variant="outline"
                        class="w-full aria-disabled:opacity-50 sm:w-auto sm:self-start"
                        [attr.aria-disabled]="unitBusy(unit) || null"
                        (click)="sendUnit(unit, false)"
                        data-testid="sheet-send-without-note"
                      >
                        Send without the note
                      </button>
                    }
                  }
                  <!-- The unit page's board holds its one unit: there is no other to choose. -->
                  @if (!actions.assetId()) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="ghost"
                      class="self-start"
                      (click)="go({ kind: 'pick' })"
                      data-testid="sheet-back"
                    >
                      Choose another
                    </button>
                  }
                </div>
              } @else {
                <div class="flex flex-col gap-3" data-testid="sheet-unit-gone">
                  <p #goneText tabindex="-1" class="text-base outline-none">
                    That unit is no longer listed.
                  </p>
                  @if (!actions.assetId()) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="self-start"
                      (click)="go({ kind: 'pick' })"
                    >
                      Choose another
                    </button>
                  }
                </div>
              }
            }

            @case ("add") {
              @if (showAddForm()) {
                <app-add-unit-step
                  [(form)]="addForm"
                  [stationId]="stationId()"
                  [lines]="lines()"
                  [busy]="newUnitBusy()"
                  (submitted)="submitNewUnit($event.input, $event.extra)"
                />
              }
              <app-send-status
                [unitKey]="newUnitKey"
                (sent)="afterNewUnit($event.result, $event.input)"
                (discarded)="focusHeading()"
              />
            }

            @case ("similar") {
              @if (similarStep(); as similar) {
                <div class="flex flex-col gap-4" data-testid="sheet-similar">
                  <p class="text-base">
                    These are already listed. If yours is one of them, report it there.
                  </p>
                  <ul class="flex flex-col gap-2">
                    @for (unit of similar.candidates; track unit.asset.id) {
                      <li
                        class="border-border flex flex-col gap-2 rounded-lg border p-3"
                        data-testid="sheet-similar-unit"
                      >
                        <span class="text-base font-semibold">
                          @if (kindWord(unit); as word) {
                            <span class="text-muted-foreground font-normal">{{ word }} · </span>
                          }
                          {{ name(unit) }}
                        </span>
                        @if (unit.asset.longDescription) {
                          <span class="text-muted-foreground text-sm">{{
                            unit.asset.longDescription
                          }}</span>
                        }
                        <app-unit-state [unit]="unit" />
                        <button
                          hlmBtn
                          size="xl"
                          variant="outline"
                          class="self-start"
                          [attr.aria-label]="'Yes, this one: ' + fullName(unit)"
                          (click)="chooseSimilar(unit)"
                          data-testid="sheet-similar-yes"
                        >
                          Yes, this one
                        </button>
                      </li>
                    }
                  </ul>
                  <button
                    hlmBtn
                    size="xl"
                    class="w-full aria-disabled:opacity-50 sm:w-auto sm:self-start"
                    [attr.aria-disabled]="newUnitBusy() || null"
                    (click)="sendDifferent(similar.input, similar.extra)"
                    data-testid="sheet-similar-no"
                  >
                    No, a different one: send
                  </button>
                  @if (actions.notesOpen() && actions.noteHeld(newUnitKey)) {
                    <button
                      hlmBtn
                      size="xl"
                      variant="outline"
                      class="w-full aria-disabled:opacity-50 sm:w-auto sm:self-start"
                      [attr.aria-disabled]="newUnitBusy() || null"
                      (click)="sendDifferent(similar.input, similar.extra, false)"
                      data-testid="sheet-similar-without-note"
                    >
                      Send without the note
                    </button>
                  }
                  <app-send-status
                    [unitKey]="newUnitKey"
                    (sent)="afterNewUnit($event.result, $event.input)"
                    (discarded)="focusHeading()"
                  />
                  <button
                    hlmBtn
                    size="xl"
                    variant="ghost"
                    class="self-start"
                    (click)="go({ kind: 'add' })"
                    data-testid="sheet-similar-back"
                  >
                    Back to the details
                  </button>
                </div>
              }
            }

            @case ("sent") {
              @if (sentStep(); as sent) {
                <div class="flex flex-col gap-4" data-testid="sheet-sent">
                  <p role="status" class="text-base" data-testid="sheet-sent-text">
                    {{ sentText(sent.unitKey) }}
                  </p>
                  @if (!undone()) {
                    @if (sentUnit(); as unit) {
                      <app-add-note [unit]="unit" (done)="afterAddedNote()" />
                    }
                  }
                  <!-- An undone report is nothing to tell the operator about. -->
                  @if (!undone()) {
                    <app-operator-contact
                      mode="tell"
                      [operators]="sentOperators()"
                      [station]="stationName()"
                      [units]="[sent.unitText]"
                      [at]="actions.now()"
                    />
                  }
                  <div class="flex flex-wrap justify-between gap-3">
                    @if (sent.entryId && !undone()) {
                      <button
                        hlmBtn
                        size="xl"
                        variant="outline"
                        class="aria-disabled:opacity-50"
                        [attr.aria-disabled]="undoing() || null"
                        [attr.aria-label]="'Undo your report on ' + sent.unitText"
                        (click)="undo(sent.unitKey, sent.entryId)"
                        data-testid="sheet-undo"
                      >
                        <ng-icon name="lucideUndo2" class="size-4" aria-hidden="true" />
                        Undo
                      </button>
                    }
                    <button
                      #doneButton
                      hlmBtn
                      size="xl"
                      class="ml-auto"
                      (click)="sheet.setOpen(false)"
                      data-testid="sheet-done"
                    >
                      Done
                    </button>
                  </div>
                </div>
              }
            }
          }
          @if (credited()) {
            <osm-credit />
          }
        </div>
      </div>
    </hlm-sheet>
  `,
})
export class ReportSheetComponent {
  protected readonly actions = inject(FaultActionsService);
  protected readonly sheet = inject(FaultSheetService);
  private readonly client = inject(GraphQLClient);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = injectIsBrowser();

  protected readonly fault = FAULT_TEXT;
  protected readonly newUnitKey = NEW_UNIT_KEY;
  protected readonly isDesktop = signal(true);
  protected readonly step = signal<Step>({ kind: "pick" });
  protected readonly addForm = signal<AddUnitForm>(emptyAddUnit());
  protected readonly chosenProblem = signal<string | null>(null);
  protected readonly problemError = signal<string | null>(null);
  /** What the rider copied off the unit's plate (`labelSeen`), under **More details**. */
  protected readonly plate = signal("");
  protected readonly plateError = signal<string | null>(null);
  protected readonly moreOpen = signal(false);
  private readonly checkingSimilar = signal(false);
  protected readonly undoing = signal(false);
  protected readonly undone = signal(false);

  private readonly heading = viewChild<ElementRef<HTMLElement>>("heading");
  private readonly body = viewChild(HlmSheetBody, { read: ElementRef<HTMLElement> });
  private readonly problemChoices = viewChild<ElementRef<HTMLElement>>("problemChoices");
  private readonly goneText = viewChild<ElementRef<HTMLElement>>("goneText");
  private readonly doneButton = viewChild<ElementRef<HTMLElement>>("doneButton");
  private readonly unitRow = viewChild(UnitRowComponent);
  private readonly sendStatus = viewChild(SendStatusComponent);
  /** Where focus goes when the add-unit form goes: the line that says why. */
  private readonly statusLine = (): ElementRef<HTMLElement> | undefined =>
    this.sendStatus()?.line();

  protected readonly stationId = computed(() => this.actions.station()?.id ?? "");
  protected readonly stationName = computed(() => this.actions.station()?.displayName ?? "");
  protected readonly lines = computed(() => this.actions.station()?.lines ?? []);

  protected readonly chosen = computed(() => {
    const step = this.step();
    return step.kind === "unit" ? this.actions.unit(step.assetId) : null;
  });
  protected readonly similarStep = computed(() => {
    const step = this.step();
    return step.kind === "similar" ? step : null;
  });
  protected readonly sentStep = computed(() => {
    const step = this.step();
    return step.kind === "sent" ? step : null;
  });
  /** The listed unit just reported, whose claim can still take a note. */
  protected readonly sentUnit = computed(() => {
    const sent = this.sentStep();
    return sent && sent.unitKey !== NEW_UNIT_KEY ? this.actions.unit(sent.unitKey) : null;
  });

  /** Lifts first, then escalators; units with problems first within each. */
  protected readonly pickList = computed(() => {
    const units = this.actions.units() ?? [];
    const rank = (unit: UnitStatus): number =>
      (isLift(unit.asset) ? 0 : 2) + (hasProblem(unit.code) ? 0 : 1);
    return [...units].sort((a, b) => rank(a) - rank(b));
  });

  /** Units that share a name with another: "Which one?" shows their "how to find it" (spec 6.3). */
  protected readonly twins = computed(() => twinIds(this.actions.units() ?? []));

  protected readonly problems = computed(() => {
    const unit = this.chosen();
    return unit
      ? (this.actions.classes().find((c) => c.code === unit.asset.assetType)?.problems ?? [])
      : [];
  });

  /** The report form shows for a unit with no open issue, while no send is waiting on the row. */
  protected readonly showReportForm = computed(() => {
    const unit = this.chosen();
    if (!unit || openIssue(unit) || !this.actions.reportingOpen()) return false;
    return !this.waiting(unit.asset.id);
  });
  /** The same for the add-unit form. */
  protected readonly showAddForm = computed(() => !this.waiting(NEW_UNIT_KEY));

  /** Whether this step shows something of a unit from OpenStreetMap, then credited under it. */
  protected readonly credited = computed(() => {
    switch (this.step().kind) {
      case "pick":
        return this.pickList().some((unit) => fromOsm(unit.asset));
      case "unit": {
        const unit = this.chosen();
        return !!unit && fromOsm(unit.asset);
      }
      case "add": {
        // The platform and entrance choices are the listed units' own.
        const mapped = (this.actions.units() ?? []).map((unit) => unit.asset).filter(fromOsm);
        const { platforms, entrances } = listedPlaces(mapped);
        return this.showAddForm() && platforms.length + entrances.length > 0;
      }
      case "similar":
        return !!this.similarStep()?.candidates.some((unit) => fromOsm(unit.asset));
      default:
        return false;
    }
  });

  protected readonly title = computed(() => {
    const step = this.step();
    switch (step.kind) {
      case "pick":
        return `Report at ${this.stationName()}`;
      case "unit": {
        const unit = this.chosen();
        if (!unit) return "Report a problem";
        return isLift(unit.asset) ? "Report this lift as not working" : "Report this escalator";
      }
      case "add":
        return "Not in this list";
      case "similar":
        return "Is it this one?";
      case "sent":
        return this.undone() ? "Undone" : "Sent";
    }
  });

  /** Every lift sheet: the list, a lift, the add-unit steps. Not an escalator's or Sent. */
  protected readonly showTrapped = computed(() => {
    const step = this.step();
    if (step.kind === "sent") return false;
    if (step.kind === "unit") {
      const unit = this.chosen();
      return !unit || isLift(unit.asset);
    }
    return true;
  });

  protected readonly newUnitBusy = computed(() => {
    const state = this.actions.rowState(NEW_UNIT_KEY)?.kind;
    return (
      this.checkingSimilar() ||
      state === "sending" ||
      state === "signing-in" ||
      !this.actions.authKnown()
    );
  });

  protected readonly sentOperators = computed(() => {
    const sent = this.sentStep();
    return sent ? operatorsFor([sent.lineId], this.lines()) : [];
  });

  constructor() {
    if (this.isBrowser && typeof window.matchMedia === "function") {
      this.isDesktop.set(window.matchMedia("(min-width: 640px)").matches);
    }
    // The chosen unit can be merged or hidden under the rider: say so where focus was.
    effect(() => {
      if (this.goneText()) untracked(() => this.keepFocus());
    });
    // Each open starts where it was opened from, with an empty form and without the last unlisted
    // unit's answer. A "Not sent" or "not signed in" for it stays: it is kept until sent or dropped.
    effect(() => {
      this.sheet.opened();
      untracked(() => {
        const start = this.sheet.start();
        this.addForm.set(emptyAddUnit());
        // A new report starts without what was typed but never sent.
        this.actions.drafts.startAfresh("report");
        if (this.actions.rowState(NEW_UNIT_KEY)?.kind === "message") {
          this.actions.clearRow(NEW_UNIT_KEY);
        }
        // The focus trap also lands on the heading (`cdkFocusInitial`); this does not depend on it.
        this.go(
          start.step === "unit" ? { kind: "unit", assetId: start.assetId } : { kind: start.step },
        );
      });
    });
  }

  /** A report waits on **Retry** or **Try again**, which send it as it was typed: its form is not
   *  offered meanwhile, as an edit there would not be sent. */
  private waiting(unitKey: string): boolean {
    const state = this.actions.rowState(unitKey)?.kind;
    return state === "not-sent" || state === "not-signed-in";
  }

  protected focusHeading(): void {
    afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.injector });
  }

  /** After an answer: focus stays in the open sheet, or the page places it if it has closed. */
  private settled(fallback?: () => ElementRef<HTMLElement> | undefined): void {
    if (this.sheet.isOpen()) this.keepFocus(fallback);
    else this.sheet.handBack();
  }

  /**
   * A change can take away the button that had focus (spec 9.4): to the chosen unit's row, else
   * `fallback`, else the gone message or the heading. Only while the sheet is open.
   */
  private keepFocus(fallback?: () => ElementRef<HTMLElement> | undefined): void {
    // The page may be gone by the time an Undo answers.
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      () => {
        if (!this.sheet.isOpen() || document.activeElement !== document.body) return;
        if (this.unitRow()?.focus()) return;
        (fallback?.() ?? this.goneText() ?? this.heading())?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected go(step: Step, focus = true): void {
    // An answer can come after the page is left, and the sheet with it (NG0911).
    if (this.destroyRef.destroyed) return;
    this.step.set(step);
    // The sheet stays mounted when closed: without this a step opens where the last one was left,
    // which can hide its first unit or **Trapped in a lift?** (spec 7.13).
    const body = this.body()?.nativeElement;
    if (body) body.scrollTop = 0;
    if (step.kind === "unit") this.sheet.unitKey = step.assetId;
    this.chosenProblem.set(null);
    this.problemError.set(null);
    this.plate.set("");
    this.plateError.set(null);
    this.moreOpen.set(false);
    this.undone.set(false);
    // Closed, the panel is inert: an answer then moves nothing inside it.
    if (focus && this.sheet.isOpen()) this.focusHeading();
  }

  protected kindWord(unit: UnitStatus): string {
    return classWord(unit.asset);
  }

  protected fullName(unit: UnitStatus): string {
    return classedName(unit.asset);
  }

  protected name(unit: UnitStatus): string {
    return unitName(unit.asset);
  }

  protected unitBusy(unit: UnitStatus): boolean {
    const state = this.actions.rowState(unit.asset.id)?.kind;
    return (
      state === "sending" ||
      state === "signing-in" ||
      !this.actions.authKnown() ||
      !unit.viewerCanSayBroken
    );
  }

  protected sendLabel(unit: UnitStatus): string {
    if (this.actions.authKnown() && !this.actions.isSignedIn()) return "Sign in and send";
    return isLift(unit.asset) ? "Send: not working" : "Send report";
  }

  protected chooseProblem(code: string): void {
    this.chosenProblem.set(code);
    this.problemError.set(null);
  }

  protected reportNote(unitKey: string): string {
    return this.actions.drafts.text(draftKey("report", unitKey));
  }

  protected typeReportNote(unitKey: string, value: string): void {
    this.actions.drafts.type(draftKey("report", unitKey), value);
  }

  /** A listed unit with no open issue, reported broken. */
  protected sendUnit(unit: UnitStatus, withNote = true): void {
    if (this.unitBusy(unit)) return;
    const problem = this.chosenProblem();
    if (this.problems().length > 1 && !problem) {
      this.problemError.set("Choose what is wrong with it.");
      afterNextRender(
        () => this.problemChoices()?.nativeElement.querySelector<HTMLElement>("input")?.focus(),
        { injector: this.injector },
      );
      return;
    }
    const plate = unit.asset.officialid
      ? { value: null, error: null }
      : checkLabelSeen(this.plate());
    this.plateError.set(plate.error);
    if (plate.error) {
      this.moreOpen.set(true);
      afterNextRender(() => document.getElementById("fault-sheet-plate")?.focus(), {
        injector: this.injector,
      });
      return;
    }
    const draft = this.actions.brokenDraft(unit, {
      ...(problem ? { problem } : {}),
      ...(plate.value ? { labelSeen: plate.value } : {}),
      note: this.actions.noteToSend(draftKey("report", unit.asset.id), withNote),
    });
    const tapped = document.activeElement;
    void this.actions.send(draft).then((result) => {
      if (result) this.afterSend(result, draft.unitKey, unit.asset.lineId, draft.unitText);
      this.settled();
      // Refused: Send stays, and the answer is on the unit's row above it, maybe scrolled away.
      if (this.sheet.isOpen() && this.step().kind === "unit") this.unitRow()?.showAnswer(tapped);
    });
  }

  /** A vote from the chosen unit's row: a "broken" the server took goes on to Sent. */
  protected onRowSent(
    unit: UnitStatus,
    event: { kind: "BROKEN" | "WORKS"; result: AssetReportResult },
  ): void {
    if (event.kind === "BROKEN") {
      this.afterSend(event.result, unit.asset.id, unit.asset.lineId, spokenUnit(unit.asset));
    }
  }

  /**
   * "Send report" on Not in this list. Sign-in starts inside the tap (a popup needs it); listed
   * units that may be the same one are looked up meanwhile and asked about first.
   */
  protected async submitNewUnit(input: NewUnitInput, extra: ReportExtra): Promise<void> {
    if (this.newUnitBusy()) return;
    const signIn = this.actions.ensureSignedIn(NEW_UNIT_KEY);
    this.checkingSimilar.set(true);
    const [signedIn, candidates] = await Promise.all([signIn, this.similar(input)]);
    this.checkingSimilar.set(false);
    if (!signedIn) {
      this.actions.notSignedIn(this.actions.newUnitDraft(input, extra));
      this.settled(this.statusLine);
      return;
    }
    if (candidates.length > 0) {
      this.go({ kind: "similar", candidates, input, extra });
      return;
    }
    await this.sendNewUnit(input, extra);
  }

  /** "Yes, this one": a note typed for the new unit goes to that unit's report, or, with an issue
   *  open there already, to add to the rider's claim on it. */
  protected chooseSimilar(unit: UnitStatus): void {
    const from = draftKey("report", NEW_UNIT_KEY);
    const note = this.actions.drafts.text(from);
    if (note) {
      this.actions.drafts.clear(from);
      if (openIssue(unit)) this.actions.drafts.keep(draftKey("add", unit.asset.id), note);
      else this.actions.drafts.type(draftKey("report", unit.asset.id), note);
    }
    this.go({ kind: "unit", assetId: unit.asset.id });
  }

  /** "No, a different one": the same details, marked as a different unit, with a new key. */
  protected sendDifferent(input: NewUnitInput, extra: ReportExtra, withNote = true): void {
    if (this.newUnitBusy()) return;
    // The box as it is now: a note left out once is not sent by the next tap.
    const note = this.actions.noteToSend(draftKey("report", NEW_UNIT_KEY), withNote);
    void this.sendNewUnit({ ...input, isDifferentUnit: true }, { ...extra, note });
  }

  private async sendNewUnit(input: NewUnitInput, extra: ReportExtra): Promise<void> {
    const draft = this.actions.newUnitDraft(input, extra);
    const result = await this.actions.send(draft);
    if (result) this.afterNewUnit(result, draft.input);
    this.settled(this.statusLine);
  }

  /**
   * The server's answer to an unlisted unit, sent from the form, "No, a different one", Retry or
   * Try again. `SIMILAR_UNIT` (the server's own check, also when the sheet's lookup was skipped)
   * asks "Is it this one?" with what was sent, so "No, a different one" keeps every detail.
   */
  protected afterNewUnit(result: AssetReportResult, sent: SendDraft["input"]): void {
    const input = "newUnit" in sent ? sent.newUnit : undefined;
    if (result.error === "SIMILAR_UNIT") {
      const ids = new Set(result.similarAssetIds);
      const candidates = (this.actions.units() ?? []).filter((unit) => ids.has(unit.asset.id));
      if (candidates.length > 0 && input) {
        const extra: ReportExtra = {
          ...("problem" in sent && sent.problem ? { problem: sent.problem } : {}),
          ...("labelSeen" in sent && sent.labelSeen ? { labelSeen: sent.labelSeen } : {}),
        };
        this.go({ kind: "similar", candidates, input, extra });
      }
      return;
    }
    // The send waited for the board's re-read, which lists the new unit under its built name.
    const added = result.assetId ? this.actions.unit(result.assetId) : null;
    this.afterSend(
      result,
      NEW_UNIT_KEY,
      added?.asset.lineId ?? input?.lineId ?? null,
      added
        ? spokenUnit(added.asset)
        : `new ${(input ? classLabel(input.kind) : "unit").toLowerCase()}`,
    );
  }

  /** A report the server took goes to Sent; anything else stays, worded, on the step. */
  private afterSend(
    result: AssetReportResult,
    unitKey: string,
    lineId: string | null,
    unitText: string,
  ): void {
    if (result.outcome !== "RECORDED" && result.outcome !== "SENT_TO_MODERATORS") return;
    this.sheet.unitKey = result.assetId ?? unitKey;
    this.go({ kind: "sent", unitKey, lineId, unitText, entryId: result.entryId });
  }

  protected sentText(unitKey: string): string {
    const state = this.actions.rowState(unitKey);
    if (state?.kind === "message") return state.text;
    if (state?.kind === "sending") return FAULT_TEXT.sending;
    return "Sent.";
  }

  protected afterAddedNote(): void {
    this.settled(this.doneButton);
  }

  protected undo(unitKey: string, entryId: string): void {
    if (this.undoing()) return;
    this.undoing.set(true);
    void this.actions.undo(unitKey, entryId).then((ok) => {
      this.undoing.set(false);
      this.undone.set(ok);
      this.settled(this.doneButton);
    });
  }

  /** Listed units the details do not rule out. A failed lookup is no list: the send still checks. */
  private async similar(input: NewUnitInput): Promise<UnitStatus[]> {
    try {
      const data = await this.client.request<SimilarUnitsQueryData>(
        SIMILAR_UNITS_QUERY,
        { input },
        undefined,
        { quiet: true, timeout: SIMILAR_TIMEOUT_MS },
      );
      return data.similarAssets;
    } catch {
      return [];
    }
  }
}
