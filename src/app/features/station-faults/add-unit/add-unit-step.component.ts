import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from "@angular/core";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideChevronDown } from "@ng-icons/lucide";

import { HlmButton } from "../../../ui/button/button";
import { HlmInput } from "../../../ui/input/input";
import {
  NOT_SURE,
  OTHER,
  checkAddUnit,
  listedPlaces,
  toggleChoice,
  type AddUnitField,
  type AddUnitForm,
} from "../data/add-unit.util";
import { FaultActionsService, type ReportExtra } from "../data/fault-actions.service";
import type { NewUnitInput } from "../data/fault.queries";
import { draftKey } from "../data/note-drafts";
import { NEW_UNIT_KEY } from "../data/pending-send.util";
import { FAULT_TEXT } from "../data/status-labels.util";
import { NoteFieldComponent } from "../note/note-field.component";
import { PlateNumberFieldComponent } from "../plate-number/plate-number-field.component";

/** A native radio or checkbox shown as a 44px chip; its checked state is the control itself, the
 *  border and the tint, never colour alone. */
const CHIP =
  "border-input has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-ring has-focus-visible:ring-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-base";
const CHIP_INPUT = "accent-primary size-4 shrink-0";
const LEGEND = "mb-2 text-base font-medium";
const ERROR = "text-destructive mb-2 text-sm font-medium";

const LEVELS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "STREET", label: "Street" },
  { value: "CONCOURSE", label: "Ticket level" },
  { value: "PLATFORM", label: "Platform" },
  { value: "LINK_BRIDGE", label: "Link bridge" },
  { value: "OTHER", label: "Another level" },
  { value: NOT_SURE, label: "Not sure" },
];
/** The fields in screen order, for focusing the first one with an error. */
const ORDER: readonly AddUnitField[] = [
  "kind",
  "levels",
  "problem",
  "platforms",
  "entrance",
  "floorLabels",
  "locationHint",
  "labelSeen",
];
const IN_MORE: ReadonlySet<AddUnitField> = new Set(["floorLabels", "locationHint", "labelSeen"]);

let nextId = 0;

/**
 * "Not in this list" (spec 7.2, 9.2): a lift or escalator the station page does not list yet. No
 * class is preselected; "Not sure" clears the other choices of its group; "Other" opens a short box
 * checked like the backend model checks it. The line is asked only at stations with more than one.
 * **More details** holds the direction (escalators), the ticket gates, the floor labels, how to
 * find it and the number on a plate (both "Only moderators see this"). While notes are on, a note
 * goes with the report. No photo yet.
 *
 * The form only checks and builds the input: the sheet signs the rider in, looks for listed units
 * that may be the same one ("Is it this one?") and sends.
 */
@Component({
  selector: "app-add-unit-step",
  imports: [NgIcon, HlmButton, HlmInput, NoteFieldComponent, PlateNumberFieldComponent],
  providers: [provideIcons({ lucideChevronDown })],
  template: `
    <form class="flex flex-col gap-5" novalidate (submit)="onSubmit($event)" data-testid="add-unit">
      <fieldset [attr.aria-describedby]="errors().kind ? ids + '-kind-error' : null">
        <legend [class]="legend">What is it?</legend>
        @if (errors().kind) {
          <p [id]="ids + '-kind-error'" [class]="error">{{ errors().kind }}</p>
        }
        <div class="flex flex-wrap gap-3">
          @for (kind of kinds; track kind.value) {
            <label [class]="chip">
              <input
                type="radio"
                [class]="chipInput"
                [name]="ids + '-kind'"
                [value]="kind.value"
                [checked]="form().kind === kind.value"
                (change)="set({ kind: kind.value, problem: null })"
                data-testid="add-kind"
              />
              {{ kind.label }}
            </label>
          }
        </div>
      </fieldset>

      <fieldset [attr.aria-describedby]="errors().levels ? ids + '-levels-error' : null">
        <legend [class]="legend">Which floors does it connect?</legend>
        @if (errors().levels) {
          <p [id]="ids + '-levels-error'" [class]="error">{{ errors().levels }}</p>
        }
        <div class="flex flex-wrap gap-3">
          @for (level of levels; track level.value) {
            <label [class]="chip">
              <input
                type="checkbox"
                [class]="chipInput"
                [value]="level.value"
                [checked]="form().levels.includes(level.value)"
                (change)="toggle('levels', level.value, $event)"
                data-testid="add-level"
              />
              {{ level.label }}
            </label>
          }
        </div>
      </fieldset>

      @if (form().kind; as kind) {
        @if (problems().length > 1) {
          <fieldset [attr.aria-describedby]="errors().problem ? ids + '-problem-error' : null">
            <legend [class]="legend">What is wrong with it?</legend>
            @if (errors().problem) {
              <p [id]="ids + '-problem-error'" [class]="error">{{ errors().problem }}</p>
            }
            <div class="flex flex-wrap gap-3">
              @for (problem of problems(); track problem.code) {
                <label [class]="chip">
                  <input
                    type="radio"
                    [class]="chipInput"
                    [name]="ids + '-problem'"
                    [value]="problem.code"
                    [checked]="form().problem === problem.code"
                    (change)="set({ problem: problem.code })"
                    data-testid="add-problem"
                  />
                  {{ problem.label }}
                </label>
              }
            </div>
          </fieldset>
        } @else if (kind === "LIFT") {
          <p class="text-base" data-testid="add-lift-only">{{ fault.liftOnly }}</p>
        }
      }

      @if (lines().length > 1) {
        <fieldset>
          <legend [class]="legend">Line</legend>
          <div class="flex flex-wrap gap-3">
            @for (line of lineChoices(); track line.value) {
              <label [class]="chip">
                <input
                  type="radio"
                  [class]="chipInput"
                  [name]="ids + '-line'"
                  [value]="line.value"
                  [checked]="form().lineId === line.value"
                  (change)="set({ lineId: line.value })"
                  data-testid="add-line"
                />
                {{ line.label }}
              </label>
            }
          </div>
        </fieldset>
      }

      <fieldset [attr.aria-describedby]="errors().platforms ? ids + '-platforms-error' : null">
        <legend [class]="legend">Platform (optional)</legend>
        @if (errors().platforms) {
          <p [id]="ids + '-platforms-error'" [class]="error">{{ errors().platforms }}</p>
        }
        <div class="flex flex-wrap gap-3">
          @for (choice of platformChoices(); track choice.value) {
            <label [class]="chip">
              <input
                type="checkbox"
                [class]="chipInput"
                [value]="choice.value"
                [checked]="form().platforms.includes(choice.value)"
                (change)="toggle('platforms', choice.value, $event)"
                data-testid="add-platform"
              />
              {{ choice.label }}
            </label>
          }
        </div>
        @if (form().platforms.includes(other)) {
          <label class="mt-3 flex flex-col gap-1.5 text-base">
            Platform number
            <input
              hlmInput
              class="h-11 max-w-40"
              inputmode="text"
              autocapitalize="characters"
              autocomplete="off"
              [value]="form().platformOther"
              [invalid]="!!errors().platforms"
              [errorVisible]="!!errors().platforms"
              (input)="set({ platformOther: valueOf($event) })"
              data-testid="add-platform-other"
            />
          </label>
        }
      </fieldset>

      <fieldset [attr.aria-describedby]="errors().entrance ? ids + '-entrance-error' : null">
        <legend [class]="legend">Entrance (optional)</legend>
        @if (errors().entrance) {
          <p [id]="ids + '-entrance-error'" [class]="error">{{ errors().entrance }}</p>
        }
        <div class="flex flex-wrap gap-3">
          @for (choice of entranceChoices(); track choice.value) {
            <label [class]="chip">
              <input
                type="radio"
                [class]="chipInput"
                [name]="ids + '-entrance'"
                [value]="choice.value"
                [checked]="form().entrance === choice.value"
                (change)="set({ entrance: choice.value })"
                data-testid="add-entrance"
              />
              {{ choice.label }}
            </label>
          }
        </div>
        @if (form().entrance === other) {
          <label class="mt-3 flex flex-col gap-1.5 text-base">
            Entrance letter
            <input
              hlmInput
              class="h-11 max-w-40"
              autocapitalize="characters"
              autocomplete="off"
              [value]="form().entranceOther"
              [invalid]="!!errors().entrance"
              [errorVisible]="!!errors().entrance"
              (input)="set({ entranceOther: valueOf($event) })"
              data-testid="add-entrance-other"
            />
          </label>
        }
      </fieldset>

      <div class="flex flex-col gap-4">
        <button
          type="button"
          hlmBtn
          variant="ghost"
          size="xl"
          class="self-start"
          [attr.aria-expanded]="moreOpen()"
          [attr.aria-controls]="ids + '-more'"
          (click)="moreOpen.set(!moreOpen())"
          data-testid="add-more-toggle"
        >
          More details
          <ng-icon
            name="lucideChevronDown"
            class="size-4 motion-safe:transition-transform"
            [class.rotate-180]="moreOpen()"
            aria-hidden="true"
          />
        </button>
        <div
          [id]="ids + '-more'"
          [hidden]="!moreOpen()"
          class="flex flex-col gap-5"
          data-testid="add-more"
        >
          @if (form().kind === "ESCALATOR") {
            <fieldset>
              <legend [class]="legend">Direction</legend>
              <div class="flex flex-wrap gap-3">
                @for (choice of directions; track choice.label) {
                  <label [class]="chip">
                    <input
                      type="radio"
                      [class]="chipInput"
                      [name]="ids + '-direction'"
                      [checked]="form().goingUp === choice.value"
                      (change)="set({ goingUp: choice.value })"
                      data-testid="add-direction"
                    />
                    {{ choice.label }}
                  </label>
                }
              </div>
            </fieldset>
          }
          <fieldset>
            <legend [class]="legend">Inside or outside the ticket gates?</legend>
            <div class="flex flex-wrap gap-3">
              @for (choice of gates; track choice.label) {
                <label [class]="chip">
                  <input
                    type="radio"
                    [class]="chipInput"
                    [name]="ids + '-gates'"
                    [checked]="form().insideGates === choice.value"
                    (change)="set({ insideGates: choice.value })"
                    data-testid="add-gates"
                  />
                  {{ choice.label }}
                </label>
              }
            </div>
          </fieldset>
          <div class="flex flex-col gap-1.5">
            <label class="text-base font-medium" [for]="ids + '-floors'">
              Floor letters or numbers, as signed
            </label>
            <p [id]="ids + '-floors-hint'" class="text-muted-foreground text-sm">
              For example G and L1.
            </p>
            @if (errors().floorLabels) {
              <p [id]="ids + '-floors-error'" [class]="error">{{ errors().floorLabels }}</p>
            }
            <input
              hlmInput
              class="h-11"
              [id]="ids + '-floors'"
              autocapitalize="characters"
              autocomplete="off"
              [attr.aria-describedby]="
                ids + '-floors-hint' + (errors().floorLabels ? ' ' + ids + '-floors-error' : '')
              "
              [value]="form().floorLabels"
              [invalid]="!!errors().floorLabels"
              [errorVisible]="!!errors().floorLabels"
              (input)="set({ floorLabels: valueOf($event) })"
              data-testid="add-floor-labels"
            />
          </div>
          <div class="flex flex-col gap-1.5">
            <label class="text-base font-medium" [for]="ids + '-hint'">How to find it</label>
            <p [id]="ids + '-hint-note'" class="text-muted-foreground text-sm">
              Only moderators see this.
            </p>
            @if (errors().locationHint) {
              <p [id]="ids + '-hint-error'" [class]="error">{{ errors().locationHint }}</p>
            }
            <input
              hlmInput
              class="h-11"
              [id]="ids + '-hint'"
              autocomplete="off"
              [attr.aria-describedby]="
                ids + '-hint-note' + (errors().locationHint ? ' ' + ids + '-hint-error' : '')
              "
              [value]="form().locationHint"
              [invalid]="!!errors().locationHint"
              [errorVisible]="!!errors().locationHint"
              (input)="set({ locationHint: valueOf($event) })"
              data-testid="add-location-hint"
            />
          </div>
          <app-plate-number-field
            [fieldId]="ids + '-plate'"
            [value]="form().labelSeen"
            (valueChange)="set({ labelSeen: $event })"
            [error]="errors().labelSeen"
          />
        </div>
      </div>

      <p class="text-muted-foreground text-sm">
        These unit details will be published as open data.
      </p>

      @if (actions.notesOpen()) {
        <app-note-field
          [fieldId]="ids + '-note'"
          [label]="fault.noteLabel"
          [hint]="fault.noteHint"
          [max]="actions.noteMax()"
          [value]="actions.drafts.text(noteKey)"
          (valueChange)="actions.drafts.type(noteKey, $event)"
        />
      }

      <button
        type="submit"
        hlmBtn
        size="xl"
        class="w-full aria-disabled:opacity-50 sm:w-auto sm:self-start"
        [attr.aria-disabled]="busy() || null"
        data-testid="add-send"
      >
        {{ sendLabel() }}
      </button>
      @if (actions.notesOpen() && actions.noteHeld(newUnitKey)) {
        <button
          type="button"
          hlmBtn
          size="xl"
          variant="outline"
          class="w-full aria-disabled:opacity-50 sm:w-auto sm:self-start"
          [attr.aria-disabled]="busy() || null"
          (click)="send(false)"
          data-testid="add-send-without-note"
        >
          Send without the note
        </button>
      }
    </form>
  `,
})
export class AddUnitStepComponent {
  readonly form = model.required<AddUnitForm>();
  readonly stationId = input.required<string>();
  readonly lines = input.required<ReadonlyArray<{ id: string; displayName: string }>>();
  /** A send or a check is under way: taps do nothing. */
  readonly busy = input(false);
  /** The form passed its checks: the unit, and the problem and plate number sent beside it. */
  readonly submitted = output<{ input: NewUnitInput; extra: ReportExtra }>();

  protected readonly actions = inject(FaultActionsService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly ids = `add-unit-${nextId++}`;
  protected readonly newUnitKey = NEW_UNIT_KEY;
  protected readonly noteKey = draftKey("report", NEW_UNIT_KEY);
  protected readonly fault = FAULT_TEXT;
  protected readonly chip = CHIP;
  protected readonly chipInput = CHIP_INPUT;
  protected readonly legend = LEGEND;
  protected readonly error = ERROR;
  protected readonly other = OTHER;
  protected readonly levels = LEVELS;
  protected readonly kinds = [
    { value: "LIFT", label: "Lift" },
    { value: "ESCALATOR", label: "Escalator" },
  ] as const;
  /** The station's listed platforms and entrances (spec 6.3); "Other" opens a box for the rest. */
  private readonly places = computed(() =>
    listedPlaces((this.actions.units() ?? []).map((unit) => unit.asset)),
  );
  protected readonly platformChoices = computed(() => withOtherAndNotSure(this.places().platforms));
  protected readonly entranceChoices = computed(() => withOtherAndNotSure(this.places().entrances));
  protected readonly directions = [
    { value: true, label: "Going up" },
    { value: false, label: "Going down" },
    { value: NOT_SURE, label: "Not sure" },
  ] as const;
  protected readonly gates = [
    { value: true, label: "Inside" },
    { value: false, label: "Outside" },
    { value: NOT_SURE, label: "Not sure" },
  ] as const;

  protected readonly moreOpen = signal(false);
  /** Errors show from the first send tap on, and follow the rider's corrections after it. */
  private readonly tried = signal(false);

  protected readonly problems = computed(() => {
    const kind = this.form().kind;
    return this.actions.classes().find((c) => c.code === kind)?.problems ?? [];
  });
  protected readonly lineChoices = computed(() => [
    ...this.lines().map((line) => ({ value: line.id, label: line.displayName })),
    { value: NOT_SURE, label: "Not sure" },
  ]);
  private readonly checked = computed(() =>
    checkAddUnit(this.form(), {
      stationId: this.stationId(),
      problemCount: this.problems().length,
    }),
  );
  protected readonly errors = computed(() => (this.tried() ? this.checked().errors : {}));

  protected readonly sendLabel = computed(() => {
    if (this.actions.authKnown() && !this.actions.isSignedIn()) return "Sign in and send";
    return this.form().kind === "LIFT" ? "Send: not working" : "Send report";
  });

  protected set(patch: Partial<AddUnitForm>): void {
    this.form.update((form) => ({ ...form, ...patch }));
  }

  protected toggle(group: "levels" | "platforms", value: string, event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    this.form.update((form) => ({ ...form, [group]: toggleChoice(form[group], value, on) }));
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.send(true);
  }

  protected send(withNote: boolean): void {
    if (this.busy()) return;
    this.tried.set(true);
    const { input, problem, labelSeen, errors } = this.checked();
    if (input) {
      const note = this.actions.noteToSend(this.noteKey, withNote);
      this.submitted.emit({
        input,
        extra: {
          ...(problem ? { problem } : {}),
          ...(labelSeen ? { labelSeen } : {}),
          ...(note ? { note } : {}),
        },
      });
      return;
    }
    const first = ORDER.find((field) => errors[field]);
    if (first && IN_MORE.has(first)) this.moreOpen.set(true);
    afterNextRender(() => this.focusField(first), { injector: this.injector });
  }

  /** Focuses the first control of the field with the first error. */
  private focusField(field: AddUnitField | undefined): void {
    if (!field) return;
    const error = this.host.querySelector(`#${this.ids}-${errorIdOf(field)}-error`);
    const group = error?.closest("fieldset, div");
    group?.querySelector<HTMLElement>("input")?.focus();
  }
}

function withOtherAndNotSure(values: readonly string[]): Array<{ value: string; label: string }> {
  return [
    ...values.map((value) => ({ value, label: value })),
    { value: OTHER, label: "Other" },
    { value: NOT_SURE, label: "Not sure" },
  ];
}

function errorIdOf(field: AddUnitField): string {
  if (field === "floorLabels") return "floors";
  if (field === "locationHint") return "hint";
  if (field === "labelSeen") return "plate";
  return field;
}
