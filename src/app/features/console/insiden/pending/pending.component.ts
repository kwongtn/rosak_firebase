import { DatePipe } from "@angular/common";
import {
  Component,
  DestroyRef,
  computed,
  inject,
  linkedSignal,
  resource,
  signal,
} from "@angular/core";
import { form as createForm, FormField, submit } from "@angular/forms/signals";
import { AuthService } from "../../../../core/auth/auth.service";
import { GraphQLClient } from "../../../../core/graphql/graphql-client";
import { eventValue } from "../../../../core/util/dom-event.util";
import { ToastService } from "../../../../ui/toast/toast.service";
import { HlmButton } from "../../../../ui/button/button";
import { HlmIconButton } from "../../../../ui/icon-button/icon-button";
import { HlmCardImports } from "../../../../ui/card/card";
import { HlmCheckbox } from "../../../../ui/checkbox/checkbox";
import { ErrorBoxComponent } from "../../../../ui/error-box/error-box";
import { HlmInput } from "../../../../ui/input/input";
import { HlmNativeSelect } from "../../../../ui/select/native-select";
import { HlmSheet, HlmSheetBody, HlmSheetFooter, HlmSheetHeader } from "../../../../ui/sheet/sheet";
import { HlmSkeleton } from "../../../../ui/skeleton/skeleton";
import { HlmTableImports } from "../../../../ui/table/table";
import { AppNavComponent } from "../../../../shell/app-nav/app-nav.component";
import { AppFooterComponent } from "../../../../shell/app-footer/app-footer.component";
import { ConsoleNavComponent } from "../../console-nav.component";
import { AssetMultiSelectComponent } from "../../../insiden/asset-multi-select/asset-multi-select.component";
import { CalendarIncidentSeverity } from "../../../insiden/data/insiden.queries";
import { injectInsidenReferenceOptions } from "../../../insiden/data/insiden-reference-options";
import { InsidenReferenceStore } from "../../../insiden/data/insiden-reference.store";
import {
  type ExtractedIncidentData,
  IncidentAiService,
} from "../../../insiden/data/incident-ai.service";
import { IncidentCardComponent } from "../../../insiden/incident-card/incident-card.component";
import {
  chronologyErrors,
  chronologyInputs,
  emptyChronology,
  moveChronology,
  removeChronology,
  toggleCollapsed,
  updateChronology,
  type ChronologyDraft,
} from "../../../insiden/incident-form/chronology-list.util";
import { applyExtractionToChronology } from "../../../insiden/incident-form/extract-data.util";
import { occurredAtInputToIso } from "../../../insiden/data/link-occurred-at.util";
import { incidentToForm } from "../../../insiden/incident-form/incident-to-form.util";
import {
  emptyIncidentFormModel,
  incidentFormSchema,
} from "../../../insiden/incident-form/incident-form.schema";
import {
  APPROVE_CHRONOLOGY_DELETION_MUTATION,
  APPROVE_INCIDENT_MUTATION,
  ApproveIncidentVars,
  ChronologyDeletionDecisionData,
  ChronologyDeletionDecisionVars,
  IncidentMutationData,
  PENDING_INCIDENTS_QUERY,
  PendingIncident,
  PendingIncidentChronology,
  PendingIncidentsQueryData,
  PendingIncidentsQueryVars,
  REJECT_CHRONOLOGY_DELETION_MUTATION,
  REJECT_INCIDENT_MUTATION,
  RejectIncidentVars,
  UPDATE_CALENDAR_INCIDENT_MUTATION,
  UpdateCalendarIncidentData,
  UpdateCalendarIncidentVars,
} from "../data/insiden-console.queries";
import {
  SEARCH_DEBOUNCE_MS,
  createTrailingDebounce,
  searchTermOrUndefined,
} from "../data/search-debounce.util";
import { isPendingIncidentStatus } from "../../../insiden/data/incident-status.util";
import { isChronologyPendingDeletion } from "../../../insiden/data/chronology-status.util";
import { PendingRowComponent } from "./pending-row.component";
import {
  PendingChronologyEditorComponent,
  type ChronologyPatch,
} from "./pending-chronology-editor.component";
import { PendingDeletionRequestsComponent } from "./pending-deletion-requests.component";
import {
  asCalendarIncident,
  buildUpdatedIncidentRow,
  isIncidentFormSaveable,
  severityLabelText,
  type ChronologyExtractState,
} from "./pending-incident.util";

const SEVERITIES: CalendarIncidentSeverity[] = ["MAJOR", "MINOR", "OTHERS"];
/** Client-side ceiling on an Extract Data call; the firebase function itself
 * runs with a 20s timeout, so a 15s front-end cap means a slow extraction is
 * surfaced to the user (and offered as a late result) rather than hanging. */
const EXTRACT_TIMEOUT_MS = 15_000;

/**
 * /console/insiden/pending — admin approval queue for calendar incidents.
 * Lists PENDING_APPROVAL submissions oldest-first with a debounced text
 * search (title/brief/details/chronology source URLs, matched server-side)
 * and per-row Approve / Reject actions. Reject requires a reason, entered
 * in a modal sheet; approve is immediate. Both remove the row locally on
 * success — the queue only ever shows what still needs a decision.
 *
 * Row click opens a fully editable detail panel: the same field set as
 * "Report an Incident" — title/brief/details, start/end datetimes, severity,
 * long-term/inaccurate flags, impact factor, lines/vehicles/stations/categories
 * multi-selects, and the full chronology editor (add/remove/collapse/reorder
 * plus per-entry AI Extract and the Summarize Incident action) — pre-filled
 * from the selected row. Save calls the IsAdmin `updateCalendarIncident`,
 * which replaces the M2M sets and chronologies verbatim, so the payload
 * carries the complete edited form state; the row and the detail card are
 * then patched locally. Approve/Reject keep operating on the queued row.
 */
@Component({
  selector: "app-console-pending-incidents",
  imports: [
    AppNavComponent,
    AppFooterComponent,
    AssetMultiSelectComponent,
    DatePipe,
    ErrorBoxComponent,
    FormField,
    HlmButton,
    HlmIconButton,
    HlmCheckbox,
    HlmInput,
    HlmNativeSelect,
    HlmSkeleton,
    HlmSheet,
    HlmSheetHeader,
    HlmSheetBody,
    HlmSheetFooter,
    ...HlmCardImports,
    ...HlmTableImports,
    ConsoleNavComponent,
    IncidentCardComponent,
    PendingRowComponent,
    PendingChronologyEditorComponent,
    PendingDeletionRequestsComponent,
  ],
  templateUrl: "./pending.component.html",
})
export class PendingIncidentsComponent {
  private readonly graphql = inject(GraphQLClient);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly ai = inject(IncidentAiService);
  private readonly searchDebouncer = createTrailingDebounce(SEARCH_DEBOUNCE_MS);

  /** The search the queue was last asked for; the debounce writes it. */
  private readonly appliedSearch = signal<string | undefined>(undefined);

  /** The queue read, keyed on the applied search. A search applied while an earlier read is in
   *  flight supersedes it, and the late answer of the superseded read is discarded. */
  private readonly queue = resource({
    params: () => ({ search: this.appliedSearch() }),
    loader: async ({ params, abortSignal }) => {
      try {
        const data = await this.graphql.request<
          PendingIncidentsQueryData,
          PendingIncidentsQueryVars
        >(PENDING_INCIDENTS_QUERY, params);
        return data.pendingCalendarIncidents;
      } catch (err) {
        // A read superseded by a newer search is discarded, so its failure is not the admin's.
        if (!abortSignal.aborted) {
          this.toast.error(
            "Couldn't load the approval queue",
            err instanceof Error ? err.message : "Unknown error",
          );
        }
        throw err;
      }
    },
  });

  /** The queue's rows. Writable, because approve, reject and save patch them locally; a read in
   *  flight or a failed read keeps the rows already on screen. */
  protected readonly rows = linkedSignal<PendingIncident[] | undefined, PendingIncident[]>({
    source: () => (this.queue.hasValue() ? this.queue.value() : undefined),
    computation: (rows, previous) => rows ?? previous?.value ?? [],
  });
  protected readonly isLoading = this.queue.isLoading;

  protected readonly skeletonRows = [0, 1, 2, 3, 4];
  protected readonly searchTerm = signal("");
  protected readonly isMutating = signal(false);

  protected readonly rejectTarget = signal<PendingIncident | null>(null);
  protected readonly rejectReason = signal("");

  protected readonly selectedRow = signal<PendingIncident | null>(null);
  protected readonly panelIncident = computed(() => {
    const row = this.selectedRow();
    return row ? asCalendarIncident(row) : null;
  });

  protected readonly isPendingIncidentStatus = isPendingIncidentStatus;

  /** Chronologies of the selected row awaiting admin deletion review (spec E1). The queue now
   * surfaces LIVE incidents with PENDING_DELETION chronologies (Task 17 queue extension), so
   * the detail panel lists them with Approve/Reject deletion actions. */
  protected readonly pendingDeletionChronologies = computed<PendingIncidentChronology[]>(() => {
    const row = this.selectedRow();
    if (!row) {
      return [];
    }
    return row.chronologies.filter((chronology) => isChronologyPendingDeletion(chronology.status));
  });

  /** Id of the chronology whose deletion decision is in flight — disables the two action
   * buttons for that row only (mirrors the per-row isMutating pattern). */
  protected readonly deletingChronologyId = signal<string | null>(null);

  /* --------------------------------------------------------------------- *
   * Full edit form state — mirrors IncidentFormComponent's field set so the
   * panel behaves identically to "Report an Incident": a Signal Forms form
   * for the flat model, separate array signals for the chronologies and the
   * affected-asset selections (dynamic/lists don't fit the flat model).
   * --------------------------------------------------------------------- */

  protected readonly model = signal(emptyIncidentFormModel());
  protected readonly incidentForm = createForm(this.model, incidentFormSchema);

  protected readonly chronologies = signal<ChronologyDraft[]>([]);
  private nextKey = 0;

  protected readonly severities = SEVERITIES;

  /** Impact factor lives outside the report form's model (the public form never
   *  exposes it), but the panel keeps it editable and echoes it in the update. */
  protected readonly editImpactFactor = signal(0);

  protected readonly selectedLineIds = signal<string[]>([]);
  protected readonly selectedVehicleIds = signal<string[]>([]);
  protected readonly selectedStationIds = signal<string[]>([]);
  protected readonly selectedCategoryIds = signal<string[]>([]);

  /** The shared reference read (`InsidenReferenceStore`): it starts when the first row is opened
   *  (`openDetail`), not at page load, and a later page or form finds it answered. */
  private readonly referenceStore = inject(InsidenReferenceStore);

  /** The option lists the public forms use (`injectInsidenReferenceOptions`), so a vehicle tagged
   *  without its line stays listed here too. */
  private readonly reference = injectInsidenReferenceOptions(
    this.selectedLineIds,
    this.selectedVehicleIds,
  );
  protected readonly referenceResource = this.reference.resource;
  protected readonly lineOptions = this.reference.lineOptions;
  protected readonly vehicleOptions = this.reference.vehicleOptions;
  protected readonly stationOptions = this.reference.stationOptions;
  protected readonly categoryOptions = this.reference.categoryOptions;

  /** Mirrors incident-form.schema's required(title/brief/startDatetime/severity)
   *  plus the end>=start tree check — Save is disabled while the form is invalid. */
  protected readonly canSave = computed(() => isIncidentFormSaveable(this.model()));

  protected readonly extractStates = signal(new Map<number, ChronologyExtractState>());
  /** The 15s caps of extractions still running; closing the panel or leaving the page clears them,
   *  so a cap cannot toast or write state for a panel that is gone. */
  private readonly extractTimers = new Set<ReturnType<typeof setTimeout>>();
  protected readonly isSummarizing = signal(false);

  protected readonly eventValue = eventValue;

  protected readonly severityLabel = severityLabelText;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearExtractTimers());
  }

  protected onSearchInput(value: string): void {
    this.searchTerm.set(value);
    this.searchDebouncer.push(() => {
      const search = searchTermOrUndefined(this.searchTerm());
      // The same term leaves the params unchanged, so only a reload retries a failed read.
      if (search === this.appliedSearch() && this.queue.status() === "error") {
        this.queue.reload();
      } else {
        this.appliedSearch.set(search);
      }
    });
  }

  protected async approve(row: PendingIncident): Promise<boolean> {
    const ok = await this.runIncidentMutation(APPROVE_INCIDENT_MUTATION, {
      incidentId: row.id,
    });
    if (ok) {
      this.removeRow(row.id);
      this.toast.success("Incident approved", `"${row.title}" is now live.`);
    }
    return ok;
  }

  protected openReject(row: PendingIncident): void {
    this.rejectTarget.set(row);
    this.rejectReason.set("");
  }

  protected cancelReject(): void {
    this.rejectTarget.set(null);
    this.rejectReason.set("");
  }

  protected async confirmReject(): Promise<void> {
    const target = this.rejectTarget();
    const reason = this.rejectReason().trim();
    if (!target || !reason) {
      return;
    }
    const ok = await this.runIncidentMutation(REJECT_INCIDENT_MUTATION, {
      incidentId: target.id,
      reason,
    });
    if (ok) {
      this.removeRow(target.id);
      this.cancelReject();
      this.toast.success("Incident rejected", "The submitter can revise and resubmit.");
    }
  }

  /** Opens the detail panel with the full edit form pre-filled from the row through
   *  `incidentToForm`, the public form's own mapping: datetimes as datetime-local values,
   *  chronologies sorted by `order` as local drafts with fresh keys, and the affected-asset ids
   *  seeded into the multi-selects. */
  protected openDetail(row: PendingIncident): void {
    this.referenceStore.start();
    const mapped = incidentToForm(row, this.nextKey);
    this.nextKey += mapped.chronologies.length;
    this.selectedRow.set(row);
    this.model.set(mapped.model);
    this.incidentForm().reset();
    this.editImpactFactor.set(row.impactFactor);
    this.chronologies.set(mapped.chronologies);
    this.extractStates.set(new Map());
    this.isSummarizing.set(false);
    this.selectedLineIds.set(mapped.selectedLineIds);
    this.selectedVehicleIds.set(mapped.selectedVehicleIds);
    this.selectedStationIds.set(mapped.selectedStationIds);
    this.selectedCategoryIds.set(mapped.selectedCategoryIds);
  }

  protected closePanel(): void {
    this.clearExtractTimers();
    this.selectedRow.set(null);
    this.model.set(emptyIncidentFormModel());
    this.incidentForm().reset();
    this.editImpactFactor.set(0);
    this.chronologies.set([]);
    this.extractStates.set(new Map());
    this.isSummarizing.set(false);
    this.selectedLineIds.set([]);
    this.selectedVehicleIds.set([]);
    this.selectedStationIds.set([]);
    this.selectedCategoryIds.set([]);
  }

  protected async approveFromPanel(): Promise<void> {
    const row = this.selectedRow();
    if (!row) {
      return;
    }
    const ok = await this.approve(row);
    if (ok) {
      this.closePanel();
    }
  }

  protected rejectFromPanel(): void {
    const row = this.selectedRow();
    if (!row) {
      return;
    }
    this.closePanel();
    this.openReject(row);
  }

  /** Admin decision on a pending-deletion chronology (spec E1): approve soft-deletes it (row
   * removed locally); reject reverts it to LIVE (tag clears). */
  protected async approveChronologyDeletion(chronology: PendingIncidentChronology): Promise<void> {
    if (!chronology.id) {
      return;
    }
    const ok = await this.runChronologyDeletionDecision(
      APPROVE_CHRONOLOGY_DELETION_MUTATION,
      { chronologyId: chronology.id },
      (row) => ({
        ...row,
        chronologies: row.chronologies.filter((c) => c.id !== chronology.id),
      }),
    );
    if (ok) {
      this.toast.success("Chronology deleted", "The chronology entry was removed.");
    }
  }

  protected async rejectChronologyDeletion(chronology: PendingIncidentChronology): Promise<void> {
    if (!chronology.id) {
      return;
    }
    const ok = await this.runChronologyDeletionDecision(
      REJECT_CHRONOLOGY_DELETION_MUTATION,
      { chronologyId: chronology.id },
      (row) => ({
        ...row,
        chronologies: row.chronologies.map((c) =>
          c.id === chronology.id ? { ...c, status: "LIVE" as const } : c,
        ),
      }),
    );
    if (ok) {
      this.toast.success("Deletion rejected", "The chronology stays live.");
    }
  }

  /** Fires the admin mutation with the admin token, patches the selected row and the queue
   * row, then drops the queue row once a LIVE incident has no PENDING_DELETION chronology
   * left (PENDING_APPROVAL incidents always stay). */
  private async runChronologyDeletionDecision(
    mutation: string,
    variables: ChronologyDeletionDecisionVars,
    patchRow: (row: PendingIncident) => PendingIncident,
  ): Promise<boolean> {
    if (this.isMutating() || this.deletingChronologyId() !== null) {
      return false;
    }
    this.isMutating.set(true);
    this.deletingChronologyId.set(variables.chronologyId);
    try {
      await this.graphql.request<ChronologyDeletionDecisionData, ChronologyDeletionDecisionVars>(
        mutation,
        variables,
      );
      const selectedId = this.selectedRow()?.id ?? null;
      this.selectedRow.update((row) => (row ? patchRow(row) : row));
      this.rows.update((rows) =>
        rows
          .map((row) => (row.id === selectedId ? patchRow(row) : row))
          .filter((row) =>
            isPendingIncidentStatus(row.status)
              ? true
              : row.chronologies.some((c) => isChronologyPendingDeletion(c.status)),
          ),
      );
      return true;
    } catch (err) {
      this.toast.error("Action failed", err instanceof Error ? err.message : "Unknown error");
      return false;
    } finally {
      this.isMutating.set(false);
      this.deletingChronologyId.set(null);
    }
  }

  /* ----------------------------------------------------------------- *
   * Form actions — same surface as IncidentFormComponent.
   * ----------------------------------------------------------------- */

  protected addChronology(): void {
    const chronology = emptyChronology(this.nextKey++);
    this.chronologies.update((list) => [...list, chronology]);
  }

  protected removeChronology(key: number): void {
    this.chronologies.update((list) => removeChronology(list, key));
    this.extractStates.update((map) => {
      const next = new Map(map);
      next.delete(key);
      return next;
    });
  }

  /** "Extract Data" — asks the Gemini-backed extractIncidentData callable to fill
   * this chronology entry from its source URL. Results within the 15s cap are
   * applied directly; anything later is offered through a replace/undo box. */
  protected async extractChronology(key: number): Promise<void> {
    const row = this.chronologies().find((c) => c.key === key);
    if (!row || (this.extractStates().get(key)?.extracting ?? false)) {
      return;
    }
    if (!this.auth.isLoggedIn()) {
      this.toast.error("Please log in", "You need an account to use AI extraction.");
      return;
    }
    const url = row.sourceUrl.trim();
    if (!url) {
      this.toast.error("Enter a source URL", "Paste a link before extracting data.");
      return;
    }

    const requestId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${key}-${Math.random().toString(36).slice(2)}`;

    this.setExtractState(key, {
      extracting: true,
      lateResult: null,
      preReplaceSnapshot: null,
      replaced: false,
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      this.setExtractState(key, {
        extracting: false,
        lateResult: null,
        preReplaceSnapshot: null,
        replaced: false,
      });
      this.toast.error("Data extraction failed", "Please fill in manually.");
    }, EXTRACT_TIMEOUT_MS);
    this.extractTimers.add(timer);

    try {
      const result = await this.ai.extract(url, requestId);
      clearTimeout(timer);
      if (this.extractStates().get(key) === undefined) {
        return;
      }
      if (timedOut) {
        this.setExtractState(key, {
          extracting: false,
          lateResult: result?.data ?? null,
          preReplaceSnapshot: null,
          replaced: false,
        });
        return;
      }
      // Answered inside the cap (data or null): release the row. Only the timeout, late-result and
      // catch paths cleared `extracting` before, so a normal extraction left the whole row locked.
      this.setExtractState(key, {
        extracting: false,
        lateResult: null,
        preReplaceSnapshot: null,
        replaced: false,
      });
      if (result) {
        this.applyExtraction(key, result.data);
      }
    } catch {
      clearTimeout(timer);
      if (!timedOut) {
        this.setExtractState(key, {
          extracting: false,
          lateResult: null,
          preReplaceSnapshot: null,
          replaced: false,
        });
      }
    } finally {
      this.extractTimers.delete(timer);
    }
  }

  private clearExtractTimers(): void {
    this.extractTimers.forEach((timer) => clearTimeout(timer));
    this.extractTimers.clear();
  }

  /** Applies a late extraction result, snapshotting the entry first so Undo can
   * restore the user's pre-replace values. */
  protected replaceWithExtraction(key: number): void {
    const state = this.extractStates().get(key);
    const row = this.chronologies().find((c) => c.key === key);
    if (!state?.lateResult || !row) {
      return;
    }
    this.extractStates.update((map) => {
      const next = new Map(map);
      next.set(key, {
        ...state,
        preReplaceSnapshot: { datetime: row.datetime, content: row.content },
        replaced: true,
      });
      return next;
    });
    this.applyExtraction(key, state.lateResult);
  }

  protected undoExtraction(key: number): void {
    const state = this.extractStates().get(key);
    if (!state?.preReplaceSnapshot || !state.replaced) {
      return;
    }
    this.chronologies.update((list) =>
      list.map((c) => (c.key === key ? { ...c, ...state.preReplaceSnapshot! } : c)),
    );
    this.extractStates.update((map) => {
      const next = new Map(map);
      next.set(key, {
        ...state,
        replaced: false,
        lateResult: null,
        preReplaceSnapshot: null,
      });
      return next;
    });
  }

  private setExtractState(key: number, state: ChronologyExtractState): void {
    this.extractStates.update((map) => {
      const next = new Map(map);
      next.set(key, state);
      return next;
    });
  }

  private applyExtraction(key: number, data: ExtractedIncidentData): void {
    this.chronologies.update((list) =>
      list.map((c) => (c.key === key ? applyExtractionToChronology(c, data) : c)),
    );
  }

  protected toggleChronologyCollapsed(key: number): void {
    this.chronologies.update((list) => toggleCollapsed(list, key));
  }

  protected moveChronologyBy(index: number, offset: -1 | 1): void {
    this.chronologies.update((list) => moveChronology(list, index, index + offset));
  }

  /** A field edit from the chronology editor — a new draft object in a new list, never an
   * in-place write, so the signal notifies (`updateChronology`, shared with the public form). */
  protected patchChronology({ key, field, value }: ChronologyPatch): void {
    this.chronologies.update((list) => updateChronology(list, key, { [field]: value }));
  }

  /** "Summarize Incident" — asks the Gemini-backed summarizeIncident callable to condense
   * the drafted chronology entries into the title/brief/details fields. */
  protected async summarize(): Promise<void> {
    if (!this.auth.isLoggedIn()) {
      this.toast.error("Please log in", "You need an account to use AI summarization.");
      return;
    }
    const entries = this.chronologies()
      .map((c) => ({
        indicator: c.indicator,
        datetime: c.datetime,
        content: c.content,
        sourceUrl: c.sourceUrl,
      }))
      .filter((c) => c.content?.trim());
    if (entries.length === 0) {
      this.toast.error(
        "Nothing to summarize",
        "Add at least one chronology entry with content first.",
      );
      return;
    }
    this.isSummarizing.set(true);
    try {
      const result = await this.ai.summarize(entries);
      if (!result) {
        return;
      }
      this.model.update((m) => ({
        ...m,
        title: result.title,
        brief: result.brief,
        details: result.details,
      }));
      this.toast.success("Summary ready", "Title, brief and details were filled in.");
    } finally {
      this.isSummarizing.set(false);
    }
  }

  /** Full edit — same field set as "Report an Incident". The backend replaces
   *  lines/vehicles/stations/categories and chronologies from the input
   *  verbatim, so the payload carries the complete form state (not just the
   *  edited scalars). A chronology row with no description is refused first, as
   *  on the public form (`chronologyErrors`). Validation runs through `submit(...)` —
   *  an invalid form is rejected before the mutation fires and the inline errors appear.
   *  On success the queue row and the detail card are patched locally. */
  protected async savePanelEdit(): Promise<void> {
    const row = this.selectedRow();
    if (!row) {
      return;
    }
    // The public form's rule: a row with anything in it needs a description.
    const [firstRowError] = chronologyErrors(this.chronologies()).values();
    if (firstRowError) {
      this.incidentForm().markAsTouched();
      this.toast.error("Check the chronology", firstRowError);
      return;
    }
    this.isMutating.set(true);
    try {
      const ok = await submit(this.incidentForm, async () => {
        const m = this.model();
        await this.graphql.request<UpdateCalendarIncidentData, UpdateCalendarIncidentVars>(
          UPDATE_CALENDAR_INCIDENT_MUTATION,
          {
            calendarIncidentId: row.id,
            input: {
              title: m.title,
              brief: m.brief,
              // The fields hold Kuala Lumpur wall time and the backend reads a naive string as that,
              // so it goes as typed. `new Date(...).toISOString()` would re-read it in the admin's
              // own zone. Start is required, so `?? m.startDatetime` never runs; it only types it.
              startDatetime: occurredAtInputToIso(m.startDatetime) ?? m.startDatetime,
              severity: m.severity as CalendarIncidentSeverity,
              endDatetime: occurredAtInputToIso(m.endDatetime),
              longTerm: m.longTerm,
              inaccurate: m.inaccurate,
              impactFactor: this.editImpactFactor(),
              details: m.details || null,
              lineIds: this.selectedLineIds(),
              vehicleIds: this.selectedVehicleIds(),
              stationIds: this.selectedStationIds(),
              categoryIds: this.selectedCategoryIds(),
              chronologies: chronologyInputs(this.chronologies()),
            },
          },
        );
        return [];
      });
      if (!ok) {
        // submit() marked the fields touched; the inline errors are showing.
        // Nothing was sent — the amended payload stays in the panel.
        return;
      }
      const updated = buildUpdatedIncidentRow({
        row,
        model: this.model(),
        impactFactor: this.editImpactFactor(),
        chronologies: this.chronologies(),
        selectedLineIds: this.selectedLineIds(),
        selectedVehicleIds: this.selectedVehicleIds(),
        selectedStationIds: this.selectedStationIds(),
        selectedCategoryIds: this.selectedCategoryIds(),
        linesById: this.referenceStore.linesById(),
        vehiclesById: this.referenceStore.vehiclesById(),
        stationsById: this.referenceStore.stationsById(),
        categoriesById: this.referenceStore.categoriesById(),
      });
      this.rows.update((rows) => rows.map((r) => (r.id === row.id ? updated : r)));
      this.selectedRow.set(updated);
      this.toast.success("Incident updated", `"${updated.title}" saved.`);
    } catch (err) {
      this.toast.error(
        "Couldn't save changes",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      this.isMutating.set(false);
    }
  }

  /** Rebuilds the local row from the saved form state so the table row and the
   *  detail card show exactly what the backend now holds (see `buildUpdatedIncidentRow`). */

  private async runIncidentMutation(
    mutation: string,
    variables: ApproveIncidentVars | RejectIncidentVars,
  ): Promise<boolean> {
    this.isMutating.set(true);
    try {
      await this.graphql.request<IncidentMutationData, typeof variables>(mutation, variables);
      return true;
    } catch (err) {
      this.toast.error("Action failed", err instanceof Error ? err.message : "Unknown error");
      return false;
    } finally {
      this.isMutating.set(false);
    }
  }

  private removeRow(id: string): void {
    this.rows.update((rows) => rows.filter((row) => row.id !== id));
  }
}
