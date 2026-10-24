import { Component, type WritableSignal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideRouter } from "@angular/router";
import { provideZonelessChangeDetection } from "@angular/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { naiveMyt, SPEC_ZONES } from "../../../../../testing/naive-myt";
import { AuthService } from "../../../../core/auth/auth.service";
import { GraphQLClient } from "../../../../core/graphql/graphql-client";
import { ToastService } from "../../../../ui/toast/toast.service";
import {
  APPROVE_CHRONOLOGY_DELETION_MUTATION,
  APPROVE_INCIDENT_MUTATION,
  PENDING_INCIDENTS_QUERY,
  REJECT_CHRONOLOGY_DELETION_MUTATION,
  REJECT_INCIDENT_MUTATION,
  UPDATE_CALENDAR_INCIDENT_MUTATION,
  type PendingIncident,
  type PendingIncidentChronology,
} from "../data/insiden-console.queries";
import { AppNavComponent } from "../../../../shell/app-nav/app-nav.component";
import { AppFooterComponent } from "../../../../shell/app-footer/app-footer.component";
import { INSIDEN_REFERENCE_QUERY } from "../../../insiden/data/insiden.queries";
import { type IncidentFormModel } from "../../../insiden/incident-form/incident-form.schema";
import { type ChronologyDraft } from "../../../insiden/incident-form/chronology-list.util";
import {
  IncidentAiService,
  type ExtractedIncidentData,
} from "../../../insiden/data/incident-ai.service";
import { PendingIncidentsComponent } from "./pending.component";
/* The real app-nav/footer pull in browser-only services (ThemeService needs
 * matchMedia); the shell chrome is irrelevant to these specs, so swap in
 * empty stand-ins. */
@Component({ selector: "app-nav", template: "" })
class StubNav {}

@Component({ selector: "app-footer", template: "" })
class StubFooter {}

/** What the shared reference read answers when a test does not care about it. */
const EMPTY_REFERENCE = { data: { lines: [], stations: [], calendarIncidentCategories: [] } };

const isReferenceRequest = (request: { method: string; body?: { query?: string } | null }) =>
  request.method === "POST" && request.body?.query === INSIDEN_REFERENCE_QUERY;

function makeRow(overrides: Partial<PendingIncident> = {}): PendingIncident {
  return {
    id: "inc-1",
    title: "LRT line down",
    brief: "Service suspended",
    details: "",
    severity: "MAJOR",
    startDatetime: naiveMyt("2026-08-01", "08:00:00"),
    endDatetime: null,
    created: naiveMyt("2026-08-01", "09:00:00"),
    lastUpdated: naiveMyt("2026-08-01", "09:00:00"),
    hasDetails: false,
    impactFactor: 0,
    longTerm: false,
    inaccurate: false,
    lines: [],
    vehicles: [],
    stations: [],
    categories: [],
    chronologies: [],
    voteScore: 0,
    voteBreakdown: { upvotes: 0, downvotes: 0 },
    userVote: 0,
    medias: [],
    ...overrides,
  };
}

/** The component's template-facing surface is `protected`; tests reach it
 * through this typed projection instead of leaking `any` into the suite. */
interface ComponentUnderTest {
  rows: WritableSignal<PendingIncident[]>;
  isLoading: () => boolean;
  rejectTarget: WritableSignal<PendingIncident | null>;
  rejectReason: WritableSignal<string>;
  selectedRow: WritableSignal<PendingIncident | null>;
  model: WritableSignal<IncidentFormModel>;
  editImpactFactor: WritableSignal<number>;
  chronologies: WritableSignal<ChronologyDraft[]>;
  selectedLineIds: WritableSignal<string[]>;
  selectedVehicleIds: WritableSignal<string[]>;
  selectedStationIds: WritableSignal<string[]>;
  selectedCategoryIds: WritableSignal<string[]>;
  canSave: () => boolean;
  referenceResource: { isLoading(): boolean };
  vehicleOptions: () => { id: string; label: string }[];
  onSearchInput(value: string): void;
  approve(row: PendingIncident): Promise<boolean>;
  openReject(row: PendingIncident): void;
  confirmReject(): Promise<void>;
  openDetail(row: PendingIncident): void;
  closePanel(): void;
  approveFromPanel(): Promise<void>;
  rejectFromPanel(): void;
  savePanelEdit(): Promise<void>;
  extractStates(): ReadonlyMap<number, { extracting: boolean; lateResult: unknown }>;
  extractChronology(key: number): Promise<void>;
  pendingDeletionChronologies(): PendingIncidentChronology[];
  deletingChronologyId: WritableSignal<string | null>;
  approveChronologyDeletion(chronology: PendingIncidentChronology): Promise<void>;
  rejectChronologyDeletion(chronology: PendingIncidentChronology): Promise<void>;
}

function asTestable(fixture: ComponentFixture<PendingIncidentsComponent>): ComponentUnderTest {
  return fixture.componentInstance as unknown as ComponentUnderTest;
}

describe("PendingIncidentsComponent", () => {
  let requestMock: ReturnType<typeof vi.fn>;
  let extractMock: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<PendingIncidentsComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    extractMock = vi.fn();
    requestMock = vi.fn().mockImplementation((query: string) => {
      if (query.includes("pendingCalendarIncidents")) {
        return Promise.resolve({ pendingCalendarIncidents: [] });
      }
      return Promise.resolve({
        lines: [],
        stations: [],
        calendarIncidentCategories: [],
      });
    });
    await TestBed.configureTestingModule({
      imports: [PendingIncidentsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClientTesting(),
        { provide: GraphQLClient, useValue: { request: requestMock } },
        {
          provide: AuthService,
          useValue: { isLoggedIn: () => true, isAdmin: () => true },
        },
        {
          provide: ToastService,
          useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
        },
        // The real service pulls in firebase/app+auth, so extraction is mocked.
        { provide: IncidentAiService, useValue: { extract: extractMock } },
      ],
    }).compileComponents();

    TestBed.overrideComponent(PendingIncidentsComponent, {
      remove: { imports: [AppNavComponent, AppFooterComponent] },
      add: { imports: [StubNav, StubFooter] },
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PendingIncidentsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    // Opening a row starts the shared reference read. A test that does not care about it leaves it
    // unanswered, so it is dropped here and verify() still catches every other open request.
    httpMock.match(isReferenceRequest);
    httpMock.verify();
    vi.useRealTimers();
  });

  /** Answers the reference read a test started by opening a row (the panel renders once it lands).
   * Call after a change detection: the request goes out when the resource's effect runs. */
  function answerReference(answer: object = EMPTY_REFERENCE): void {
    for (const request of httpMock.match(isReferenceRequest)) {
      request.flush(answer);
    }
  }

  /** Zoneless whenStable() does not track the queue resource's first read —
   * wait for the queue query (and the loading flag to drop). */
  async function initialLoadsSettled(component: ComponentUnderTest): Promise<void> {
    await fixture.whenStable();
    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(component.isLoading()).toBe(false));
  }

  function callsFor(queryFragment: string): [string, Record<string, unknown>][] {
    return requestMock.mock.calls.filter((call) => (call[0] as string).includes(queryFragment)) as [
      string,
      Record<string, unknown>,
    ][];
  }

  it("loads the queue on init without a search filter", async () => {
    await initialLoadsSettled(asTestable(fixture));

    const [, vars] = callsFor("pendingCalendarIncidents")[0];
    expect(vars).toEqual({ search: undefined });
  });

  it("debounces typing and refetches once with the trimmed term after 300ms", async () => {
    await initialLoadsSettled(asTestable(fixture));
    vi.useFakeTimers();
    requestMock.mockClear();

    const component = asTestable(fixture);
    // The applied term reaches the queue read on the next change detection.
    async function advance(ms: number): Promise<void> {
      await vi.advanceTimersByTimeAsync(ms);
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(0);
    }

    component.onSearchInput("  lrt");
    component.onSearchInput("  lrt kl ");
    await advance(299);
    expect(callsFor("pendingCalendarIncidents")).toHaveLength(0);

    await advance(1);
    expect(callsFor("pendingCalendarIncidents")).toHaveLength(1);
    const [, vars] = callsFor("pendingCalendarIncidents")[0];
    expect(vars).toEqual({ search: "lrt kl" });
  });

  it("runs a search applied while an earlier read is in flight, and drops the earlier answer", async () => {
    const component = asTestable(fixture);
    await initialLoadsSettled(component);
    const answers: ((rows: PendingIncident[]) => void)[] = [];
    requestMock.mockImplementation(
      () =>
        new Promise((resolve) =>
          answers.push((rows) => resolve({ pendingCalendarIncidents: rows })),
        ),
    );

    component.onSearchInput("lrt");
    await vi.waitFor(() => expect(callsFor("pendingCalendarIncidents")).toHaveLength(2));
    // The first search is still unanswered when the second one is applied.
    component.onSearchInput("kl sentral");
    await vi.waitFor(() => expect(callsFor("pendingCalendarIncidents")).toHaveLength(3));
    expect(callsFor("pendingCalendarIncidents")[2][1]).toEqual({ search: "kl sentral" });

    answers[1]([makeRow({ id: "kl" })]);
    await vi.waitFor(() => expect(component.rows().map((row) => row.id)).toEqual(["kl"]));
    answers[0]([makeRow({ id: "lrt" })]);
    await fixture.whenStable();
    expect(component.rows().map((row) => row.id)).toEqual(["kl"]);
    expect(component.isLoading()).toBe(false);
  });

  it("keeps the rows on screen and toasts when a later read fails", async () => {
    const component = asTestable(fixture);
    await initialLoadsSettled(component);
    component.rows.set([makeRow({ id: "kept" })]);
    requestMock.mockRejectedValueOnce(new Error("backend down"));

    component.onSearchInput("lrt");
    await vi.waitFor(() => expect(callsFor("pendingCalendarIncidents")).toHaveLength(2));
    await vi.waitFor(() => expect(component.isLoading()).toBe(false));

    expect(component.rows().map((row) => row.id)).toEqual(["kept"]);
    expect(TestBed.inject(ToastService).error).toHaveBeenCalledWith(
      "Couldn't load the approval queue",
      "backend down",
    );
  });

  it("retries a failed read when the same search is applied again, and does not refetch a good one", async () => {
    const component = asTestable(fixture);
    await initialLoadsSettled(component);
    vi.useFakeTimers();
    requestMock.mockClear();
    requestMock.mockRejectedValueOnce(new Error("backend down"));

    async function apply(term: string): Promise<void> {
      component.onSearchInput(term);
      await vi.advanceTimersByTimeAsync(300);
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(0);
    }

    await apply("lrt");
    await apply(" lrt "); // the same trimmed term after a failed read: retried
    await apply("lrt"); // the same term after a good read: not refetched

    expect(callsFor("pendingCalendarIncidents").map(([, vars]) => vars)).toEqual([
      { search: "lrt" },
      { search: "lrt" },
    ]);
  });

  it("does not toast when a read superseded by a newer search fails", async () => {
    const component = asTestable(fixture);
    await initialLoadsSettled(component);
    const answers: { resolve: (rows: PendingIncident[]) => void; reject: (err: Error) => void }[] =
      [];
    requestMock.mockImplementation(
      () =>
        new Promise((resolve, reject) =>
          answers.push({ resolve: (rows) => resolve({ pendingCalendarIncidents: rows }), reject }),
        ),
    );

    component.onSearchInput("lrt");
    await vi.waitFor(() => expect(callsFor("pendingCalendarIncidents")).toHaveLength(2));
    component.onSearchInput("kl sentral");
    await vi.waitFor(() => expect(callsFor("pendingCalendarIncidents")).toHaveLength(3));

    answers[1].resolve([makeRow({ id: "kl" })]);
    await vi.waitFor(() => expect(component.rows().map((row) => row.id)).toEqual(["kl"]));
    answers[0].reject(new Error("stale read failed"));
    await new Promise((done) => setTimeout(done, 0));

    expect(TestBed.inject(ToastService).error).not.toHaveBeenCalled();
    expect(component.rows().map((row) => row.id)).toEqual(["kl"]);
  });

  it("approve calls the approve mutation and removes the row", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockResolvedValue({ ok: true });

    const component = asTestable(fixture);
    component.rows.set([makeRow()]);
    await component.approve(makeRow());

    expect(requestMock).toHaveBeenCalledTimes(1);
    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(APPROVE_INCIDENT_MUTATION);
    expect(vars).toEqual({ incidentId: "inc-1" });
    expect(component.rows()).toEqual([]);
  });

  it("confirmReject refuses to fire without a reason", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();

    const component = asTestable(fixture);
    component.openReject(makeRow());
    component.rejectReason.set("   ");
    await component.confirmReject();

    expect(requestMock).not.toHaveBeenCalled();
  });

  it("confirmReject calls the reject mutation with the reason and closes the modal", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockResolvedValue({ ok: true });

    const component = asTestable(fixture);
    component.rows.set([makeRow({ id: "inc-9" })]);
    component.openReject(makeRow({ id: "inc-9" }));
    component.rejectReason.set("Duplicate of #12");
    await component.confirmReject();

    expect(requestMock).toHaveBeenCalledTimes(1);
    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(REJECT_INCIDENT_MUTATION);
    expect(vars).toEqual({ incidentId: "inc-9", reason: "Duplicate of #12" });
    expect(component.rows()).toEqual([]);
    expect(component.rejectTarget()).toBeNull();
  });

  it("keeps the row when the mutation fails", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockRejectedValueOnce(new Error("backend down"));

    const component = asTestable(fixture);
    component.rows.set([makeRow()]);
    await component.approve(makeRow());

    expect(component.rows().map((r) => r.id)).toEqual(["inc-1"]);
  });

  describe("shared reference data", () => {
    it("is not read at page load", async () => {
      await initialLoadsSettled(asTestable(fixture));

      httpMock.expectNone(isReferenceRequest);
    });

    it("is read when the first row opens, and not again for the next row", async () => {
      const component = asTestable(fixture);
      await initialLoadsSettled(component);

      component.openDetail(makeRow({ id: "a" }));
      fixture.detectChanges();
      // The pickers show their skeleton, not "No lines available.", while the first read is out.
      expect(component.referenceResource.isLoading()).toBe(true);
      httpMock.expectOne(isReferenceRequest).flush(EMPTY_REFERENCE);
      await fixture.whenStable();
      expect(component.referenceResource.isLoading()).toBe(false);

      component.closePanel();
      component.openDetail(makeRow({ id: "b" }));
      fixture.detectChanges();
      httpMock.expectNone(isReferenceRequest);
    });

    it("labels the tags of a saved row", async () => {
      const component = asTestable(fixture);
      await initialLoadsSettled(component);
      requestMock.mockClear();
      requestMock.mockResolvedValue({ updateCalendarIncident: { ok: true } });
      const row = makeRow();
      component.rows.set([row]);
      component.openDetail(row);
      fixture.detectChanges();
      answerReference({
        data: {
          lines: [
            {
              id: "l9",
              code: "AGL",
              displayName: "Ampang Line",
              vehicleTypes: [
                {
                  id: "t9",
                  displayName: "Train",
                  vehicles: [{ id: "v9", identificationNo: "42" }],
                },
              ],
            },
          ],
          stations: [{ id: "s9", displayName: "Bandaraya", lines: [] }],
          calendarIncidentCategories: [{ id: "c9", name: "Signal fault" }],
        },
      });
      await fixture.whenStable();
      component.selectedLineIds.set(["l9"]);
      component.selectedVehicleIds.set(["v9"]);
      component.selectedStationIds.set(["s9"]);
      component.selectedCategoryIds.set(["c9"]);

      await component.savePanelEdit();

      const saved = component.rows()[0];
      expect(saved.lines.map((line) => line.displayName)).toEqual(["Ampang Line"]);
      expect(saved.vehicles.map((vehicle) => vehicle.identificationNo)).toEqual(["42"]);
      expect(saved.stations.map((station) => station.displayName)).toEqual(["Bandaraya"]);
      expect(saved.categories.map((category) => category.name)).toEqual(["Signal fault"]);
    });
  });

  it("openDetail selects the row and prefills the full edit form", () => {
    const component = asTestable(fixture);
    const row = makeRow({
      title: "Original title",
      brief: "Original brief",
      details: "Original details",
      severity: "MINOR",
      endDatetime: naiveMyt("2026-08-01", "10:00:00"),
      longTerm: true,
      inaccurate: true,
      impactFactor: 2,
      lines: [{ id: "l1", code: "KJL", displayName: "Kelana Jaya" }],
      vehicles: [{ id: "v1", identificationNo: "18" }],
      stations: [{ id: "s1", displayName: "KL Sentral" }],
      categories: [{ id: "c1", name: "Signal" }],
      chronologies: [
        {
          order: 0,
          indicator: "RED",
          datetime: naiveMyt("2026-08-01", "08:30:00"),
          content: "Halt at KL Sentral",
          sourceUrl: "https://x.com/halt",
        },
      ],
    });

    component.openDetail(row);

    expect(component.selectedRow()).toEqual(row);
    expect(component.model()).toEqual({
      title: "Original title",
      brief: "Original brief",
      details: "Original details",
      startDatetime: "2026-08-01T08:00",
      endDatetime: "2026-08-01T10:00",
      severity: "MINOR",
      longTerm: true,
      inaccurate: true,
    });
    expect(component.editImpactFactor()).toBe(2);
    expect(component.chronologies()).toHaveLength(1);
    expect(component.chronologies()[0].indicator).toBe("RED");
    expect(component.chronologies()[0].datetime).toBe("2026-08-01T08:30");
    expect(component.chronologies()[0].content).toBe("Halt at KL Sentral");
    expect(component.chronologies()[0].sourceUrl).toBe("https://x.com/halt");
    expect(component.chronologies()[0].collapsed).toBe(false);
    expect(component.selectedLineIds()).toEqual(["l1"]);
    expect(component.selectedVehicleIds()).toEqual(["v1"]);
    expect(component.selectedStationIds()).toEqual(["s1"]);
    expect(component.selectedCategoryIds()).toEqual(["c1"]);
  });

  it("openDetail sorts chronologies oldest-first and preserves an empty indicator timezone", () => {
    const component = asTestable(fixture);
    const row = makeRow({
      chronologies: [
        {
          order: 1,
          indicator: "GREEN",
          datetime: "2026-08-01T10:00:00Z",
          content: "Fixed",
          sourceUrl: null,
        },
        {
          order: 0,
          indicator: "BLUE",
          datetime: "2026-08-01T08:00:00Z",
          content: "Start",
          sourceUrl: null,
        },
      ],
    });

    component.openDetail(row);

    expect(component.chronologies().map((c) => c.indicator)).toEqual(["BLUE", "GREEN"]);
    expect(component.chronologies()[0].content).toBe("Start");
  });

  it("says under Start and End that they are Malaysia time, as the public form does", () => {
    const component = asTestable(fixture);
    component.openDetail(makeRow());
    fixture.detectChanges();

    const hints = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '[data-testid="kl-time-hint"]',
    );
    // Start and End: the default row has no chronology entry.
    expect(Array.from(hints, (hint) => hint.textContent?.trim())).toEqual(
      Array(2).fill("Malaysia time (UTC+8)"),
    );
  });

  it("keeps a vehicle tagged without its line in the vehicle options (shared reference options)", async () => {
    const component = asTestable(fixture);
    component.openDetail(
      makeRow({
        lines: [{ id: "l2", code: "AGL", displayName: "Ampang" }],
        vehicles: [{ id: "v1", identificationNo: "18" }],
      }),
    );
    fixture.detectChanges();
    httpMock.expectOne(isReferenceRequest).flush({
      data: {
        lines: [
          {
            id: "l1",
            code: "KJL",
            displayName: "Kelana Jaya",
            vehicleTypes: [
              {
                id: "t1",
                displayName: "Train",
                vehicles: [{ id: "v1", identificationNo: "18" }],
              },
            ],
          },
          {
            id: "l2",
            code: "AGL",
            displayName: "Ampang",
            vehicleTypes: [
              {
                id: "t2",
                displayName: "Train",
                vehicles: [{ id: "v2", identificationNo: "42" }],
              },
            ],
          },
        ],
        stations: [],
        calendarIncidentCategories: [],
      },
    });
    await fixture.whenStable();

    expect(component.vehicleOptions().map((option) => option.id)).toEqual(["v2", "v1"]);
  });

  it("closePanel clears the selection and resets the edit form", () => {
    const component = asTestable(fixture);
    component.openDetail(makeRow());
    component.model.set({
      ...component.model(),
      title: "Edited title",
    });

    component.closePanel();

    expect(component.selectedRow()).toBeNull();
    expect(component.model().title).toBe("");
    expect(component.editImpactFactor()).toBe(0);
    expect(component.chronologies()).toEqual([]);
    expect(component.selectedLineIds()).toEqual([]);
    expect(component.selectedVehicleIds()).toEqual([]);
    expect(component.selectedStationIds()).toEqual([]);
    expect(component.selectedCategoryIds()).toEqual([]);
  });

  it("canSave reflects the schema-required fields (title/brief/start/severity)", () => {
    const component = asTestable(fixture);
    component.openDetail(makeRow());

    // Every required field is prefilled from the row → valid.
    expect(component.canSave()).toBe(true);

    component.model.set({ ...component.model(), title: "   " });
    expect(component.canSave()).toBe(false);

    component.model.set({ ...component.model(), title: "T", severity: "" });
    expect(component.canSave()).toBe(false);

    component.model.set({
      ...component.model(),
      severity: "MAJOR",
      endDatetime: "2000-01-01T00:00",
    });
    expect(component.canSave()).toBe(false);

    component.model.set({ ...component.model(), endDatetime: "" });
    expect(component.canSave()).toBe(true);
  });

  it("approveFromPanel approves, removes the row and closes the panel", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockResolvedValue({ ok: true });

    const component = asTestable(fixture);
    const row = makeRow();
    component.rows.set([row]);
    component.openDetail(row);
    await component.approveFromPanel();

    expect(requestMock).toHaveBeenCalledTimes(1);
    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(APPROVE_INCIDENT_MUTATION);
    expect(vars).toEqual({ incidentId: "inc-1" });
    expect(component.rows()).toEqual([]);
    expect(component.selectedRow()).toBeNull();
  });

  it("rejectFromPanel closes the detail panel and opens the reject modal", () => {
    const component = asTestable(fixture);
    component.openDetail(makeRow());

    component.rejectFromPanel();

    expect(component.selectedRow()).toBeNull();
    expect(component.rejectTarget()?.id).toBe("inc-1");
  });

  it("savePanelEdit sends the full edited form state and patches the row", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockImplementation((query: string) => {
      if (query.includes("updateCalendarIncident")) {
        return Promise.resolve({ updateCalendarIncident: { ok: true } });
      }
      return Promise.resolve({
        lines: [],
        stations: [],
        calendarIncidentCategories: [],
      });
    });

    const component = asTestable(fixture);
    const row = makeRow({
      endDatetime: "2026-08-01T10:00:00Z",
      longTerm: true,
      inaccurate: true,
      impactFactor: 2,
      details: "Full details",
      lines: [{ id: "l1", code: "KJL", displayName: "Kelana Jaya" }],
      vehicles: [{ id: "v1", identificationNo: "18" }],
      stations: [{ id: "s1", displayName: "KL Sentral" }],
      categories: [{ id: "c1", name: "Signal" }],
      chronologies: [
        {
          order: 0,
          indicator: "BLUE",
          datetime: "2026-08-01T08:00:00Z",
          content: "Start",
          sourceUrl: null,
        },
      ],
    });
    component.rows.set([row]);
    component.openDetail(row);
    component.model.set({
      title: "Fixed title",
      brief: "Fixed brief",
      details: "Fixed details",
      startDatetime: "2026-08-01T08:30",
      endDatetime: "",
      severity: "MAJOR",
      longTerm: false,
      inaccurate: true,
    });
    component.editImpactFactor.set(3);
    component.chronologies.set([
      {
        key: 99,
        indicator: "GREEN",
        datetime: "2026-08-01T09:00",
        sourceUrl: "https://x.com/fix",
        content: "Fixed",
        collapsed: false,
      },
    ]);
    component.selectedVehicleIds.set(["v1", "v2"]);
    component.selectedCategoryIds.set(["c1", "c2"]);
    await component.savePanelEdit();

    const mutationCalls = callsFor("updateCalendarIncident");
    expect(mutationCalls).toHaveLength(1);
    const [, vars] = mutationCalls[0];
    expect(vars).toEqual({
      calendarIncidentId: "inc-1",
      input: {
        title: "Fixed title",
        brief: "Fixed brief",
        details: "Fixed details",
        startDatetime: "2026-08-01T08:30:00",
        endDatetime: null,
        severity: "MAJOR",
        longTerm: false,
        inaccurate: true,
        impactFactor: 3,
        lineIds: ["l1"],
        vehicleIds: ["v1", "v2"],
        stationIds: ["s1"],
        categoryIds: ["c1", "c2"],
        chronologies: [
          {
            indicator: "GREEN",
            datetime: "2026-08-01T09:00:00",
            sourceUrl: "https://x.com/fix",
            content: "Fixed",
          },
        ],
      },
    });
    expect(component.rows()[0].title).toBe("Fixed title");
    expect(component.rows()[0].impactFactor).toBe(3);
    expect(component.rows()[0].hasDetails).toBe(true);
    expect(component.rows()[0].chronologies).toHaveLength(1);
    expect(component.selectedRow()?.title).toBe("Fixed title");
  });

  /**
   * The form holds Kuala Lumpur wall time and the backend reads a naive string as that, so a save
   * sends the digits as typed whatever zone the admin's browser is in. `new Date(...).toISOString()`
   * moved them by the distance between that zone and UTC, and the patched row held that shifted
   * instant.
   */
  describe.each(SPEC_ZONES)("savePanelEdit's start and end in TZ=%s", (zone) => {
    beforeEach(() => {
      vi.stubEnv("TZ", zone);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    /** Opens `row`, applies `edit` to the form, saves, and returns the sent input and the page. */
    async function saveEdited(row: PendingIncident, edit: Partial<IncidentFormModel>) {
      const component = asTestable(fixture);
      await initialLoadsSettled(component);
      requestMock.mockClear();
      requestMock.mockResolvedValue({ updateCalendarIncident: { ok: true } });
      component.rows.set([row]);
      component.openDetail(row);
      component.model.update((m) => ({ ...m, ...edit }));
      await component.savePanelEdit();

      const [, vars] = callsFor("updateCalendarIncident")[0];
      const input = vars["input"] as { startDatetime: string; endDatetime: string | null };
      return { component, input };
    }

    it("runs in the zone it names", () => {
      // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
      expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(zone === "UTC" ? 0 : -480);
    });

    it("sends back the start and end the backend holds when only the title changes", async () => {
      const { component, input } = await saveEdited(
        makeRow({
          startDatetime: naiveMyt("2026-10-24", "09:00:00"),
          endDatetime: naiveMyt("2026-10-24", "17:30:00"),
        }),
        { title: "Renamed" },
      );

      expect(input.startDatetime).toBe("2026-10-24T09:00:00");
      expect(input.endDatetime).toBe("2026-10-24T17:30:00");
      // The patched row keeps the backend's own shape too.
      expect(component.rows()[0].startDatetime).toBe("2026-10-24T09:00:00");
      expect(component.rows()[0].endDatetime).toBe("2026-10-24T17:30:00");
    });

    it("sends the times the admin types as that wall time, also just after midnight", async () => {
      const { component, input } = await saveEdited(makeRow(), {
        startDatetime: "2026-10-24T00:30",
        endDatetime: "2026-10-24T07:45",
      });

      expect(input.startDatetime).toBe("2026-10-24T00:30:00");
      expect(input.endDatetime).toBe("2026-10-24T07:45:00");
      expect(component.rows()[0].startDatetime).toBe("2026-10-24T00:30:00");
      expect(component.rows()[0].endDatetime).toBe("2026-10-24T07:45:00");
    });
  });

  it("savePanelEdit sends the chronology rows the public form would: blank ones dropped, text trimmed", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockResolvedValue({ updateCalendarIncident: { ok: true } });

    const component = asTestable(fixture);
    const row = makeRow();
    component.rows.set([row]);
    component.openDetail(row);
    component.chronologies.set([
      { key: 1, indicator: "GREEN", datetime: "", sourceUrl: "", content: " ", collapsed: false },
      {
        key: 2,
        indicator: "RED",
        datetime: "",
        sourceUrl: " https://x.com/a ",
        content: " Halt ",
        collapsed: false,
      },
    ]);
    await component.savePanelEdit();

    const [, vars] = callsFor("updateCalendarIncident")[0];
    expect((vars["input"] as { chronologies: unknown }).chronologies).toEqual([
      { indicator: "RED", datetime: null, sourceUrl: "https://x.com/a", content: "Halt" },
    ]);
    expect(component.rows()[0].chronologies).toEqual([
      { order: 0, indicator: "RED", datetime: "", content: "Halt", sourceUrl: "https://x.com/a" },
    ]);
  });

  it("savePanelEdit refuses a chronology row that has a URL but no description", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();

    const component = asTestable(fixture);
    component.openDetail(makeRow());
    component.chronologies.set([
      {
        key: 1,
        indicator: "RED",
        datetime: "",
        sourceUrl: "https://x.com/a",
        content: " ",
        collapsed: false,
      },
    ]);
    await component.savePanelEdit();

    expect(callsFor("updateCalendarIncident")).toHaveLength(0);
    expect(TestBed.inject(ToastService).error).toHaveBeenCalledWith(
      "Check the chronology",
      "Entry 1 has no description. Fill it in or remove it.",
    );
  });

  it("savePanelEdit refuses to fire while the form is invalid", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();

    const component = asTestable(fixture);
    component.openDetail(makeRow());
    component.model.set({ ...component.model(), title: "" });
    await component.savePanelEdit();

    expect(callsFor("updateCalendarIncident")).toHaveLength(0);
    expect(component.selectedRow()?.title).toBe("LRT line down");
  });

  it("pendingDeletionChronologies lists only flagged rows of the selected incident", () => {
    const component = asTestable(fixture);
    const row = makeRow({
      status: "LIVE",
      chronologies: [
        {
          id: "chr-1",
          order: 0,
          indicator: "BLUE",
          datetime: "2026-08-01T08:00:00Z",
          content: "Marked",
          sourceUrl: null,
          status: "pending_deletion",
        },
        {
          id: "chr-2",
          order: 1,
          indicator: "GREEN",
          datetime: "2026-08-01T09:00:00Z",
          content: "Live row",
          sourceUrl: null,
          status: "LIVE",
        },
      ],
    });

    expect(component.pendingDeletionChronologies()).toHaveLength(0);
    component.openDetail(row);
    expect(component.pendingDeletionChronologies().map((c) => c.id)).toEqual(["chr-1"]);
  });

  it("approveChronologyDeletion fires the approve mutation, removes the row, and drops the queue entry", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockResolvedValue({ approveChronologyDeletion: { ok: true } });

    const component = asTestable(fixture);
    const row = makeRow({
      status: "LIVE",
      chronologies: [
        {
          id: "chr-1",
          order: 0,
          indicator: "BLUE",
          datetime: "2026-08-01T08:00:00Z",
          content: "Marked",
          sourceUrl: null,
          status: "PENDING_DELETION",
        },
      ],
    });
    component.rows.set([row]);
    component.openDetail(row);
    await component.approveChronologyDeletion(component.pendingDeletionChronologies()[0]);

    expect(requestMock).toHaveBeenCalledTimes(1);
    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(APPROVE_CHRONOLOGY_DELETION_MUTATION);
    expect(vars).toEqual({ chronologyId: "chr-1" });
    expect(component.pendingDeletionChronologies()).toHaveLength(0);
    expect(component.selectedRow()?.chronologies).toHaveLength(0);
    expect(component.rows()).toHaveLength(0);
  });

  it("rejectChronologyDeletion reverts the status to LIVE and keeps a PENDING_APPROVAL row queued", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockResolvedValue({ rejectChronologyDeletion: { ok: true } });

    const component = asTestable(fixture);
    const row = makeRow({
      status: "PENDING_APPROVAL",
      chronologies: [
        {
          id: "chr-1",
          order: 0,
          indicator: "BLUE",
          datetime: "2026-08-01T08:00:00Z",
          content: "Marked",
          sourceUrl: null,
          status: "PENDING_DELETION",
        },
      ],
    });
    component.rows.set([row]);
    component.openDetail(row);
    await component.rejectChronologyDeletion(component.pendingDeletionChronologies()[0]);

    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(REJECT_CHRONOLOGY_DELETION_MUTATION);
    expect(vars).toEqual({ chronologyId: "chr-1" });
    expect(component.pendingDeletionChronologies()).toHaveLength(0);
    expect(component.selectedRow()?.chronologies[0].status).toBe("LIVE");
    expect(component.rows()).toHaveLength(1);
  });

  it("keeps the row untouched and toasts verbatim when the deletion decision fails", async () => {
    await initialLoadsSettled(asTestable(fixture));
    requestMock.mockClear();
    requestMock.mockRejectedValueOnce(new Error("Chronology was already deleted"));

    const component = asTestable(fixture);
    const row = makeRow({
      status: "LIVE",
      chronologies: [
        {
          id: "chr-1",
          order: 0,
          indicator: "BLUE",
          datetime: "2026-08-01T08:00:00Z",
          content: "Marked",
          sourceUrl: null,
          status: "PENDING_DELETION",
        },
      ],
    });
    component.rows.set([row]);
    component.openDetail(row);
    await component.approveChronologyDeletion(component.pendingDeletionChronologies()[0]);

    expect(component.pendingDeletionChronologies().map((c) => c.id)).toEqual(["chr-1"]);
    expect(component.rows()).toHaveLength(1);
  });

  describe("chronology field edits", () => {
    async function openWithOneEntry(component: ComponentUnderTest): Promise<void> {
      component.openDetail(
        makeRow({
          chronologies: [
            {
              order: 0,
              indicator: "RED",
              datetime: "2026-08-01T08:30:00Z",
              content: "typed by hand",
              sourceUrl: "https://x.com/halt",
            },
          ],
        }),
      );
      fixture.detectChanges();
      answerReference();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    function control<T extends HTMLElement>(selector: string): T {
      const found = (fixture.nativeElement as HTMLElement).querySelector<T>(
        `section[app-pending-chronology-editor] ${selector}`,
      );
      if (!found) throw new Error(`${selector} not rendered`);
      return found;
    }

    it("replaces the edited draft in a new list instead of mutating it in place", async () => {
      const component = asTestable(fixture);
      await openWithOneEntry(component);
      const listBefore = component.chronologies();
      const draftBefore = listBefore[0];

      const textarea = control<HTMLTextAreaElement>("textarea");
      textarea.value = "edited";
      textarea.dispatchEvent(new Event("input", { bubbles: true }));

      expect(component.chronologies()).not.toBe(listBefore);
      expect(component.chronologies()[0].content).toBe("edited");
      expect(component.chronologies()[0].key).toBe(draftBefore.key);
      expect(draftBefore.content).toBe("typed by hand");
    });

    it("applies an indicator change to the matching entry only", async () => {
      const component = asTestable(fixture);
      await openWithOneEntry(component);

      const select = control<HTMLSelectElement>("select");
      select.value = "BLUE";
      select.dispatchEvent(new Event("change", { bubbles: true }));

      expect(component.chronologies()[0].indicator).toBe("BLUE");
      expect(component.chronologies()[0].content).toBe("typed by hand");
    });

    it("routes an edit by key: the other entry keeps its object", async () => {
      const component = asTestable(fixture);
      component.openDetail(
        makeRow({
          chronologies: [
            {
              order: 0,
              indicator: "RED",
              datetime: "2026-08-01T08:30:00Z",
              content: "first",
              sourceUrl: null,
            },
            {
              order: 1,
              indicator: "GREEN",
              datetime: "2026-08-01T09:30:00Z",
              content: "second",
              sourceUrl: null,
            },
          ],
        }),
      );
      fixture.detectChanges();
      answerReference();
      await fixture.whenStable();
      fixture.detectChanges();
      const [firstBefore, secondBefore] = component.chronologies();

      const textareas = (
        fixture.nativeElement as HTMLElement
      ).querySelectorAll<HTMLTextAreaElement>("section[app-pending-chronology-editor] textarea");
      expect(textareas).toHaveLength(2);
      textareas[1].value = "second, edited";
      textareas[1].dispatchEvent(new Event("input", { bubbles: true }));

      const [first, second] = component.chronologies();
      expect(first).toBe(firstBefore);
      expect(second).not.toBe(secondBefore);
      expect(second.content).toBe("second, edited");
      expect(second.key).toBe(secondBefore.key);
    });
  });

  describe("Extract Data", () => {
    const EXTRACTED: ExtractedIncidentData = {
      title: "Halt at KL Sentral",
      datetime: "2026-08-01T09:30:00+08:00",
      content: "Trains held at KL Sentral",
      source_url: "https://x.com/halt",
      indicator: "disruption",
      severity: "major",
      affected_lines: [],
      affected_stations: [],
    };

    /** Opens the panel on a row whose only chronology entry has a source URL; returns its key. */
    async function openPanel(component: ComponentUnderTest): Promise<number> {
      component.openDetail(
        makeRow({
          chronologies: [
            {
              order: 0,
              indicator: "RED",
              datetime: "2026-08-01T08:30:00Z",
              content: "typed by hand",
              sourceUrl: "https://x.com/halt",
            },
          ],
        }),
      );
      fixture.detectChanges();
      answerReference();
      await fixture.whenStable();
      fixture.detectChanges();
      return component.chronologies()[0].key;
    }

    /** The five controls Extract locks while it runs: indicator, datetime, URL, content, button. */
    function editorControls(): Array<
      HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement
    > {
      const editor = (fixture.nativeElement as HTMLElement).querySelector(
        "section[app-pending-chronology-editor]",
      );
      if (!editor) throw new Error("chronology editor not rendered");
      const extractButton = Array.from(editor.querySelectorAll("button")).find((button) =>
        /Extract/.test(button.textContent ?? ""),
      );
      if (!extractButton) throw new Error("Extract button not rendered");
      return [
        ...editor.querySelectorAll<HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement>(
          "select, input[type='datetime-local'], input[type='url'], textarea",
        ),
        extractButton,
      ];
    }

    it("locks the row while extracting, then unlocks it and applies the result", async () => {
      const component = asTestable(fixture);
      const key = await openPanel(component);
      let resolveExtract!: (value: unknown) => void;
      extractMock.mockReturnValueOnce(new Promise((done) => (resolveExtract = done)));

      const request = component.extractChronology(key);
      fixture.detectChanges();
      expect(component.extractStates().get(key)?.extracting).toBe(true);
      expect(editorControls().map((control) => control.disabled)).toEqual([
        true,
        true,
        true,
        true,
        true,
      ]);

      resolveExtract({ requestId: "r1", data: EXTRACTED });
      await request;
      fixture.detectChanges();

      // The reported bug: nothing cleared `extracting` on this path, so the row stayed locked.
      expect(component.extractStates().get(key)?.extracting).toBe(false);
      expect(component.chronologies()[0].content).toBe(EXTRACTED.content);
      expect(editorControls().map((control) => control.disabled)).toEqual([
        false,
        false,
        false,
        false,
        false,
      ]);
      expect(extractMock).toHaveBeenCalledWith("https://x.com/halt", expect.any(String));
    });

    it("unlocks the row and keeps what was typed when the extraction returns nothing", async () => {
      const component = asTestable(fixture);
      const key = await openPanel(component);
      extractMock.mockResolvedValueOnce(null);

      await component.extractChronology(key);
      fixture.detectChanges();

      expect(component.extractStates().get(key)?.extracting).toBe(false);
      expect(component.chronologies()[0].content).toBe("typed by hand");
      expect(editorControls().every((control) => !control.disabled)).toBe(true);
    });

    it("keeps a result that misses the 15s cap as a late result instead of applying it", async () => {
      const component = asTestable(fixture);
      const key = await openPanel(component);
      let resolveExtract!: (value: unknown) => void;
      extractMock.mockReturnValueOnce(new Promise((done) => (resolveExtract = done)));
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      const request = component.extractChronology(key);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(component.extractStates().get(key)?.extracting).toBe(false);

      resolveExtract({ requestId: "r1", data: EXTRACTED });
      await request;

      expect(component.extractStates().get(key)?.lateResult).toEqual(EXTRACTED);
      expect(component.chronologies()[0].content).toBe("typed by hand");
    });

    it("drops the 15s cap when the panel closes or the page is left", async () => {
      const component = asTestable(fixture);
      extractMock.mockReturnValue(new Promise(() => undefined));
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      void component.extractChronology(await openPanel(component));
      component.closePanel();
      const key = await openPanel(component);
      void component.extractChronology(key);
      fixture.destroy();
      await vi.advanceTimersByTimeAsync(15_000);

      expect(TestBed.inject(ToastService).error).not.toHaveBeenCalled();
      expect(component.extractStates().get(key)?.extracting).toBe(true);
    });
  });
});
