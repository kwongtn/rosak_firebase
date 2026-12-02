import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../../core/auth/auth.service";
import { GraphQLClient } from "../../../core/graphql/graphql-client";
import { ToastService } from "../../../ui/toast/toast.service";
import { IncidentFormComponent } from "../incident-form/incident-form.component";
import { LinkFormComponent } from "../link-form/link-form.component";
import { IncidentAiService } from "./incident-ai.service";
import { INSIDEN_REFERENCE_QUERY, type InsidenReferenceQueryData } from "./insiden.queries";
import { InsidenReferenceStore } from "./insiden-reference.store";

// V2 runs on both lines, so it carries both codes.
const ANSWER: InsidenReferenceQueryData = {
  lines: [
    {
      id: "1",
      code: "KJL",
      displayName: "Kelana Jaya Line",
      vehicleTypes: [
        {
          id: "t1",
          displayName: "Train",
          vehicles: [
            { id: "V1", identificationNo: "1001" },
            { id: "V2", identificationNo: "1002" },
          ],
        },
      ],
    },
    {
      id: "2",
      code: "AGL",
      displayName: "Ampang Line",
      vehicleTypes: [
        {
          id: "t2",
          displayName: "Train",
          vehicles: [
            { id: "V2", identificationNo: "1002" },
            { id: "V3", identificationNo: "1003" },
          ],
        },
      ],
    },
  ],
  stations: [
    { id: "S1", displayName: "KL Sentral", lines: [{ id: "1", code: "KJL" }] },
    { id: "S2", displayName: "Bandaraya", lines: [] },
  ],
  calendarIncidentCategories: [{ id: "C1", name: "Just Reporting" }],
};

const isReferenceRequest = (request: { method: string; body?: { query?: string } | null }) =>
  request.method === "POST" && request.body?.query === INSIDEN_REFERENCE_QUERY;

describe("InsidenReferenceStore", () => {
  let httpMock: HttpTestingController;
  let store: InsidenReferenceStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    store = TestBed.inject(InsidenReferenceStore);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it("makes no request until it is started", () => {
    TestBed.tick();

    httpMock.expectNone(isReferenceRequest);
    expect(store.resource.isLoading()).toBe(false);
    expect(store.resource.data()).toBeUndefined();
    expect(store.lineOptions()).toEqual([]);
    expect(store.linesById().size).toBe(0);
    expect(store.vehicleParentCodes().size).toBe(0);
  });

  it("reads once however often it is started, and not again once answered", async () => {
    store.start();
    store.start();
    TestBed.tick();

    expect(store.resource.isLoading()).toBe(true);
    httpMock.expectOne(isReferenceRequest).flush({ data: ANSWER });
    await vi.waitFor(() => expect(store.resource.data()).toBeDefined());

    store.start();
    TestBed.tick();
    expect(store.resource.isLoading()).toBe(false);
    httpMock.expectNone(isReferenceRequest);
  });

  it("builds the lookups and the option lists once from the answer", async () => {
    store.start();
    TestBed.tick();
    httpMock.expectOne(isReferenceRequest).flush({ data: ANSWER });
    await vi.waitFor(() => expect(store.resource.data()).toBeDefined());

    expect([...store.linesById().keys()]).toEqual(["1", "2"]);
    expect(store.linesById().get("2")?.code).toBe("AGL");
    expect([...store.vehiclesById().keys()]).toEqual(["V1", "V2", "V3"]);
    expect(store.vehiclesById().get("V3")).toEqual({ id: "V3", identificationNo: "1003" });
    expect(store.stationsById().get("S1")?.displayName).toBe("KL Sentral");
    expect(store.categoriesById().get("C1")?.name).toBe("Just Reporting");
    expect(store.vehicleParentCodes().get("V2")).toEqual(["KJL", "AGL"]);
    expect(store.vehicleParentCodes().get("V1")).toEqual(["KJL"]);

    expect(store.lineOptions()).toEqual([
      { id: "1", label: "KJL — Kelana Jaya Line" },
      { id: "2", label: "AGL — Ampang Line" },
    ]);
    expect(store.stationOptions()).toEqual([
      { id: "S1", label: "KL Sentral", parentCodes: ["KJL"] },
      { id: "S2", label: "Bandaraya", parentCodes: [] },
    ]);
    expect(store.categoryOptions()).toEqual([{ id: "C1", label: "Just Reporting" }]);

    // One computation serves every reader.
    expect(store.linesById()).toBe(store.linesById());
    expect(store.lineOptions()).toBe(store.lineOptions());
  });

  it("keeps graphqlResource's error and retry surface, and recovers on a retry", async () => {
    store.start();
    TestBed.tick();
    httpMock
      .expectOne(isReferenceRequest)
      .flush(null, { status: 500, statusText: "Internal Server Error" });
    await vi.waitFor(() => expect(store.resource.hasError()).toBe(true));
    expect(store.resource.data()).toBeUndefined();
    expect(store.resource.retryCountdownSec()).not.toBeNull();

    store.resource.retryNow();
    TestBed.tick();
    httpMock.expectOne(isReferenceRequest).flush({ data: ANSWER });

    await vi.waitFor(() => expect(store.resource.data()).toBeDefined());
    expect(store.resource.hasError()).toBe(false);
    expect(store.resource.retryCountdownSec()).toBeNull();
  });
});

describe("InsidenReferenceStore across the forms", () => {
  /** The template-facing surface the two forms share; both keep it `protected`. */
  interface FormUnderTest {
    referenceResource: { isLoading(): boolean; hasError(): boolean; reload(): boolean };
    lineOptions(): { id: string; label: string }[];
  }
  const surfaceOf = <T>(fixture: ComponentFixture<T>) =>
    fixture.componentInstance as unknown as FormUnderTest;

  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [IncidentFormComponent, LinkFormComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: () => true, isAdmin: () => false } },
        { provide: GraphQLClient, useValue: { request: vi.fn() } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
        // The real service reaches for Firebase Auth and the network; neither form needs it here.
        { provide: IncidentAiService, useValue: {} },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it("shows one failed read in both forms, and one retry heals both", async () => {
    const incident = TestBed.createComponent(IncidentFormComponent);
    incident.detectChanges();
    const link = TestBed.createComponent(LinkFormComponent);
    link.detectChanges();

    httpMock
      .expectOne(isReferenceRequest)
      .flush(null, { status: 500, statusText: "Internal Server Error" });
    await vi.waitFor(() => expect(surfaceOf(incident).referenceResource.hasError()).toBe(true));
    expect(surfaceOf(link).referenceResource.hasError()).toBe(true);

    // The Retry button of either form calls `reload()` on the one shared read.
    surfaceOf(link).referenceResource.reload();
    TestBed.tick();
    httpMock.expectOne(isReferenceRequest).flush({ data: ANSWER });
    await vi.waitFor(() => expect(surfaceOf(incident).lineOptions()).toHaveLength(2));

    expect(surfaceOf(incident).referenceResource.hasError()).toBe(false);
    expect(surfaceOf(link).referenceResource.hasError()).toBe(false);
    expect(surfaceOf(link).lineOptions()).toHaveLength(2);
  });

  it("reads the reference data once for the incident form and the link form", async () => {
    const incident = TestBed.createComponent(IncidentFormComponent);
    incident.detectChanges();
    const link = TestBed.createComponent(LinkFormComponent);
    link.detectChanges();

    // Both forms are waiting on the same single request.
    expect(surfaceOf(incident).referenceResource.isLoading()).toBe(true);
    expect(surfaceOf(link).referenceResource.isLoading()).toBe(true);
    httpMock.expectOne(isReferenceRequest).flush({ data: ANSWER });
    await incident.whenStable();
    await link.whenStable();

    expect(surfaceOf(incident).referenceResource.isLoading()).toBe(false);
    expect(surfaceOf(link).referenceResource.isLoading()).toBe(false);
    expect(surfaceOf(incident).lineOptions()).toHaveLength(2);
    expect(surfaceOf(link).lineOptions()).toBe(surfaceOf(incident).lineOptions());

    // A form created after the answer finds it, with no second request.
    const late = TestBed.createComponent(LinkFormComponent);
    late.detectChanges();
    expect(surfaceOf(late).referenceResource.isLoading()).toBe(false);
    expect(surfaceOf(late).lineOptions()).toHaveLength(2);
  });
});
