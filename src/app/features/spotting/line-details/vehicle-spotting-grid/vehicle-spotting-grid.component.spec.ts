import { provideZonelessChangeDetection, type WritableSignal } from "@angular/core";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VehicleRow, VehicleType } from "../../data/spotting.queries";
import { VehicleSpottingGridComponent } from "./vehicle-spotting-grid.component";
import { DAY_GRID_HEADER_H, ROW_H } from "./vehicle-spotting-grid.data.util";

const LINE_ID = "1";

/** Jul/Aug/Sep 2026 — the window `LineSpottingGrid` is asked for. */
const MONTHS = [
  new Date(Date.UTC(2026, 6, 1)),
  new Date(Date.UTC(2026, 7, 1)),
  new Date(Date.UTC(2026, 8, 1)),
];

function makeVehicle(id: string, identificationNo: string): VehicleRow {
  return {
    id,
    identificationNo,
    status: "IN_SERVICE",
    nickname: null,
    lastSpottingDate: null,
    lastSpottedAt: null,
    inServiceSince: null,
    spottingCount: 0,
    notes: null,
    incidentCount: 0,
    wheelStatus: null,
  };
}

function makeVehicleType(id: string, displayName: string, vehicles: VehicleRow[]): VehicleType {
  return {
    id,
    internalName: id,
    displayName,
    vehicleStatusInServiceCount: vehicles.length,
    vehicleStatusNotSpottedCount: 0,
    vehicleStatusOutOfServiceCount: 0,
    vehicleStatusDecommissionedCount: 0,
    vehicleStatusMarriedCount: 0,
    vehicleStatusTestingCount: 0,
    vehicleStatusUnknownCount: 0,
    vehicleTotalCount: vehicles.length,
    vehicles,
  };
}

/** Two non-empty sections (sorted Alpha → Beta) with 3 vehicles total. */
const VEHICLE_TYPES: VehicleType[] = [
  makeVehicleType("type-a", "Alpha Class", [makeVehicle("v1", "101"), makeVehicle("v2", "102")]),
  makeVehicleType("type-b", "Beta Class", [makeVehicle("v3", "201")]),
];

/** Must run BEFORE `TestBed.createComponent` — the component reads `matchMedia` while
 * constructing to derive its `isNarrow` layout signal. */
function stubMatchMedia(matches: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function bodyScroll(root: HTMLElement): HTMLElement {
  const body = root.querySelector<HTMLElement>('[data-testid="grid-body-scroll"]');
  if (!body) {
    throw new Error('grid-body-scroll ([data-testid="grid-body-scroll"]) is missing');
  }
  return body;
}

describe("VehicleSpottingGridComponent", () => {
  let httpMock: HttpTestingController;
  /** Query text of every `LineSpottingGrid` request `render()` flushed. */
  let gridQueries: string[];

  beforeEach(() => {
    gridQueries = [];
    vi.stubGlobal("requestAnimationFrame", (_callback: FrameRequestCallback) => 0);
  });

  afterEach(() => {
    try {
      // A test that looks at the pending state leaves its grid query open; answer it, so a failed
      // assertion cannot leave the stubs behind for the next test.
      answerGridRequests();
      httpMock.verify();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  /** Answers every `LineSpottingGrid` request the grid has made so far. */
  function answerGridRequests(): void {
    httpMock
      .match(
        (request) => request.method === "POST" && request.body.query.includes("LineSpottingGrid"),
      )
      .forEach((request) => {
        gridQueries.push(request.request.body.query);
        request.flush({
          data: {
            lines: [
              {
                id: LINE_ID,
                vehicleSpottingTrends: [{ dateKey: "2026-08-10", count: 2, vehicle: { id: "v1" } }],
              },
            ],
          },
        });
      });
  }

  /** `answer: false` leaves the grid query pending, so the sizing skeleton is still on screen
   * (`afterEach` answers it). */
  async function render(
    matches: boolean,
    answer = true,
  ): Promise<ComponentFixture<VehicleSpottingGridComponent>> {
    stubMatchMedia(matches);
    await TestBed.configureTestingModule({
      imports: [VehicleSpottingGridComponent],
      providers: [provideZonelessChangeDetection(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(VehicleSpottingGridComponent);
    fixture.componentRef.setInput("lineId", LINE_ID);
    fixture.componentRef.setInput("vehicleTypes", VEHICLE_TYPES);
    fixture.componentRef.setInput("months", MONTHS);
    fixture.componentRef.setInput("statusFilter", null);
    fixture.componentRef.setInput("stickyOffset", 0);
    fixture.detectChanges();

    if (answer) {
      answerGridRequests();
      await fixture.whenStable();
      fixture.detectChanges();
    }
    return fixture;
  }

  it("asks the backend for non-zero rows only: the grid reads a missing key as 0", async () => {
    await render(true);

    expect(gridQueries).toHaveLength(1);
    expect(gridQueries[0]).toContain("addZero: false");
  });

  describe("mobile layout (<768px)", () => {
    let fixture: ComponentFixture<VehicleSpottingGridComponent>;
    let root: HTMLElement;

    beforeEach(async () => {
      fixture = await render(false);
      root = fixture.nativeElement as HTMLElement;
    });

    it("hides the desktop names table", () => {
      expect(root.querySelector('[data-testid="grid-names-table"]')).toBeNull();
    });

    it("renders one full-width type row per non-empty section", () => {
      expect(root.querySelectorAll('[data-testid="grid-mobile-type-row"]').length).toBe(2);
    });

    it("renders one full-width name row per vehicle", () => {
      expect(root.querySelectorAll('[data-testid="grid-mobile-vehicle-row"]').length).toBe(3);
    });

    it("pins every type label and vehicle name with sticky left-0", () => {
      const pins = root.querySelectorAll<HTMLElement>(
        '[data-testid="grid-mobile-type-label"], [data-testid="grid-mobile-name-pin"]',
      );

      // 2 type labels + 3 vehicle name pins — keeps the class assertions below from
      // passing vacuously when the mobile rows are missing entirely.
      expect(pins.length).toBe(5);
      for (const pin of Array.from(pins)) {
        expect(pin.classList.contains("sticky")).toBe(true);
        expect(pin.classList.contains("left-0")).toBe(true);
      }
    });

    it("stacks each vehicle's name row directly above its own date row", () => {
      const nameRow = bodyScroll(root).querySelector<HTMLElement>(
        '[data-testid="grid-mobile-vehicle-row"]',
      );
      expect(nameRow).not.toBeNull();
      expect(nameRow?.tagName).toBe("TR");

      const dateRow = nameRow?.nextElementSibling;
      expect(dateRow?.tagName).toBe("TR");
      expect(dateRow?.querySelectorAll("td").length).toBeGreaterThan(0);
      expect(dateRow?.getAttribute("data-testid")).toBeNull();
    });

    it("stacks each type label row directly above its per-date totals row", () => {
      const typeRow = bodyScroll(root).querySelector<HTMLElement>(
        '[data-testid="grid-mobile-type-row"]',
      );
      expect(typeRow).not.toBeNull();
      expect(typeRow?.tagName).toBe("TR");

      const totalsRow = typeRow?.nextElementSibling;
      expect(totalsRow?.tagName).toBe("TR");
      expect(totalsRow?.querySelectorAll("td").length).toBeGreaterThan(0);
      expect(totalsRow?.querySelector('[data-testid="grid-mobile-vehicle-row"]')).toBeNull();
    });

    it("collapses a type's vehicle rows from its mobile label while keeping the label and totals", () => {
      const label = root.querySelector<HTMLElement>('[data-testid="grid-mobile-type-label"]');
      expect(label).not.toBeNull();

      label?.click();
      fixture.detectChanges();

      // Alpha Class (2 vehicles) collapsed → only Beta Class's single row is left.
      expect(root.querySelectorAll('[data-testid="grid-mobile-vehicle-row"]').length).toBe(1);
      expect(root.querySelectorAll('[data-testid="grid-mobile-type-row"]').length).toBe(2);

      const typeRows = root.querySelectorAll<HTMLElement>('[data-testid="grid-mobile-type-row"]');
      const firstTypeRow = typeRows[0];
      const totalsRow = firstTypeRow.nextElementSibling;
      expect(totalsRow?.tagName).toBe("TR");
      expect(totalsRow?.querySelectorAll("td").length).toBeGreaterThan(0);

      // The surviving name row belongs to Beta Class — it follows Beta's own type row.
      const remainingNameRow = root.querySelector<HTMLElement>(
        '[data-testid="grid-mobile-vehicle-row"]',
      );
      expect(remainingNameRow).not.toBeNull();
      if (remainingNameRow) {
        expect(
          typeRows[1].compareDocumentPosition(remainingNameRow) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
    });

    it("renders the pinned type label with the same look classes as the in-flow type label", () => {
      const inFlow = root.querySelector<HTMLElement>('[data-testid="grid-mobile-type-label"]');
      const pinned = root.querySelector<HTMLElement>('[data-testid="grid-mobile-pinned-label"]');
      expect(inFlow).not.toBeNull();
      expect(pinned).not.toBeNull();

      // Pinning swaps the in-flow label for this overlay copy, so any class unique to the overlay is
      // a visible font/size/colour/border change mid-pin. Every overlay class must exist on the
      // in-flow label (which additionally carries the positioning classes sticky/left-0/w-fit).
      const inFlowClasses = new Set(inFlow?.classList ?? []);
      expect(Array.from(pinned?.classList ?? []).filter((c) => !inFlowClasses.has(c))).toEqual([]);

      // The overlay lives outside <table class="text-xs">, so it must set the size/colour explicitly.
      expect(pinned?.classList.contains("text-xs")).toBe(true);
      expect(pinned?.classList.contains("text-muted-foreground")).toBe(true);

      // Its per-date totals cells must match the in-flow totals row's bottom border, not add a top one.
      const totalsCells = Array.from(
        root.querySelectorAll<HTMLElement>('[data-testid="grid-mobile-pinned"] td'),
      );
      expect(totalsCells.length).toBeGreaterThan(0);
      for (const cell of totalsCells) {
        expect(cell.classList.contains("border-b")).toBe(true);
        expect(cell.classList.contains("border-t")).toBe(false);
      }
    });
  });

  describe("desktop layout (>=768px)", () => {
    let root: HTMLElement;

    beforeEach(async () => {
      const fixture = await render(true);
      root = fixture.nativeElement as HTMLElement;
    });

    it("renders the desktop names table with the Vehicle header", () => {
      const namesTable = root.querySelector<HTMLElement>('[data-testid="grid-names-table"]');
      expect(namesTable).not.toBeNull();
      expect(namesTable?.querySelector<HTMLElement>("th")?.textContent?.trim()).toBe("Vehicle");
    });

    it("renders the desktop day mirror wrapper", () => {
      expect(root.querySelector('[data-testid="grid-day-mirror"]')).not.toBeNull();
    });

    it("does not render any mobile-only rows", () => {
      expect(root.querySelectorAll('[data-testid^="grid-mobile-"]').length).toBe(0);
    });
  });

  describe("sizing skeleton (stands in for the body on the server and while a window loads)", () => {
    interface SkeletonInternals {
      skeletonHeight(): number;
      toggleCollapsed(typeId: string): void;
    }

    /** The day header plus one row per section label and vehicle: 2 labels + 3 vehicles. */
    const BODY_ROWS = 5;

    function skeletonStyleHeight(fixture: ComponentFixture<VehicleSpottingGridComponent>): string {
      const skeleton = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        '[data-testid="spotting-grid-skeleton"]',
      );
      if (!skeleton) {
        throw new Error("the grid shows no skeleton while its query is pending");
      }
      return skeleton.style.height;
    }

    it("is as tall as the desktop grid while the window loads", async () => {
      const fixture = await render(true, false);

      expect(skeletonStyleHeight(fixture)).toBe(`${DAY_GRID_HEADER_H + BODY_ROWS * ROW_H}px`);
    });

    it("is twice the row height below 768px, where every label and vehicle has a name row", async () => {
      const fixture = await render(false, false);

      expect(skeletonStyleHeight(fixture)).toBe(`${DAY_GRID_HEADER_H + BODY_ROWS * ROW_H * 2}px`);
    });

    it("leaves out the vehicle rows of a collapsed type but keeps its label", async () => {
      const fixture = await render(false);
      const internals = fixture.componentInstance as unknown as SkeletonInternals;

      internals.toggleCollapsed("type-a");

      // Alpha Class collapsed: its 2 vehicles go, 1 label + (1 label + 1 vehicle) are left.
      expect(internals.skeletonHeight()).toBe(DAY_GRID_HEADER_H + 3 * ROW_H * 2);
    });
  });

  describe("hover tooltip (one delegated listener on the body)", () => {
    let fixture: ComponentFixture<VehicleSpottingGridComponent>;
    let root: HTMLElement;
    let tbody: HTMLElement;

    /** v1's date cell for 2026-08-10: July has 31 columns, so August 10 is column 40. */
    function v1Aug10(): HTMLTableCellElement {
      const cell = root.querySelector<HTMLTableRowElement>('tr[data-vehicle-id="v1"]')?.cells[40];
      if (!cell) {
        throw new Error("v1's date row or its 2026-08-10 cell is missing");
      }
      return cell;
    }

    function tooltipText(): string | undefined {
      return root.querySelector("app-spotting-count-tooltip")?.textContent?.replace(/\s+/g, " ");
    }

    function hover(target: Element): void {
      target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      fixture.detectChanges();
    }

    beforeEach(async () => {
      fixture = await render(true);
      root = fixture.nativeElement as HTMLElement;
      const body = bodyScroll(root).querySelector("tbody");
      if (!body) {
        throw new Error("the grid body has no <tbody>");
      }
      tbody = body;
    });

    it("shows the hovered cell's vehicle, date and count", () => {
      hover(v1Aug10());

      expect(tooltipText()).toContain("101");
      expect(tooltipText()).toContain("2026-08-10 · 2 spottings");
    });

    it("keeps the tooltip while the pointer moves onto the cell's pill, then reads a missing key as 0", () => {
      const cell = v1Aug10();
      hover(cell);
      const pill = cell.querySelector("div");
      expect(pill).not.toBeNull();
      if (pill) {
        hover(pill);
      }
      expect(tooltipText()).toContain("2026-08-10 · 2 spottings");

      const nextDay = cell.nextElementSibling;
      expect(nextDay).not.toBeNull();
      if (nextDay) {
        hover(nextDay);
      }
      expect(tooltipText()).toContain("2026-08-11 · 0 spottings");
    });

    it("is dismissed by a page scroll and shown again by the next hover onto the cell or its pill", () => {
      const cell = v1Aug10();
      hover(cell);
      window.dispatchEvent(new Event("scroll"));
      fixture.detectChanges();
      expect(tooltipText()).toBeUndefined();

      const pill = cell.querySelector("div");
      expect(pill).not.toBeNull();
      if (pill) {
        hover(pill);
      }
      expect(tooltipText()).toContain("2026-08-10 · 2 spottings");
    });

    it("clears on a totals cell and when the pointer leaves the body", () => {
      hover(v1Aug10());
      const totalsCell = tbody.querySelector("tr:not([data-vehicle-id]) td");
      expect(totalsCell).not.toBeNull();
      if (totalsCell) {
        hover(totalsCell);
      }
      expect(tooltipText()).toBeUndefined();

      hover(v1Aug10());
      expect(tooltipText()).toBeDefined();
      tbody.dispatchEvent(new MouseEvent("mouseleave"));
      fixture.detectChanges();
      expect(tooltipText()).toBeUndefined();
    });
  });

  describe("monthLabelShift", () => {
    interface MonthLabelInternals {
      monthLabelShift(group: { startIndex: number; key: string; columns: unknown[] }): number;
      monthLabelWidths: WritableSignal<Record<string, number>>;
      headerScrollLeft: WritableSignal<number>;
      bodyScrollWidth: WritableSignal<number>;
    }

    /** 31 columns starting at index 30 — month span 840..1708 (COL_W = 28), label 80px wide. */
    const GROUP = { startIndex: 30, key: "test-month", columns: new Array(31) as unknown[] };
    /** monthWidth (868) − labelSpace (80 + the 4px breathing room) — the farthest right the
     * label may sit inside its own month. */
    const MONTH_MAX_SHIFT = 784;

    let internals: MonthLabelInternals;

    beforeEach(async () => {
      const fixture = await render(true);
      internals = fixture.componentInstance as unknown as MonthLabelInternals;
      internals.monthLabelWidths.set({ "test-month": 80 });
      internals.bodyScrollWidth.set(400);
    });

    it("rides the month's leading edge while entering from the right", () => {
      // Only 40px of the month visible at the right edge — used to pin to the viewport edge
      // (shift −44) and get clipped by the <th> instead of sliding in with the month.
      internals.headerScrollLeft.set(480);
      expect(internals.monthLabelShift(GROUP)).toBe(0);
    });

    it("rides the month's leading edge while exiting to the right (pushed away, not covered)", () => {
      // Only 20px of the month left at the right edge — used to go negative (shift −64).
      internals.headerScrollLeft.set(460);
      expect(internals.monthLabelShift(GROUP)).toBe(0);
    });

    it("pins flush to the right viewport edge once the visible slice fits the label", () => {
      // viewRight 1000 → 1000 − labelSpace − monthStart.
      internals.headerScrollLeft.set(600);
      expect(internals.monthLabelShift(GROUP)).toBe(76);
    });

    it("rides the month's trailing edge while exiting to the left (unchanged reference)", () => {
      // 40px of the month left at the left edge → flush against the trailing edge.
      internals.headerScrollLeft.set(1668);
      expect(internals.monthLabelShift(GROUP)).toBe(MONTH_MAX_SHIFT);
    });

    it("pins flush to the left viewport edge while the month is on its way out", () => {
      // viewLeft − monthStart.
      internals.headerScrollLeft.set(1600);
      expect(internals.monthLabelShift(GROUP)).toBe(760);
    });

    it("rests centered in the month when neither edge is near", () => {
      // resting 1234 − monthStart 840.
      internals.headerScrollLeft.set(1100);
      expect(internals.monthLabelShift(GROUP)).toBe(394);
    });

    it("never lets the label leave its own month box across the whole scroll range", () => {
      for (let scrollLeft = -500; scrollLeft <= 2208; scrollLeft += 50) {
        internals.headerScrollLeft.set(scrollLeft);
        const shift = internals.monthLabelShift(GROUP);
        expect(shift).toBeGreaterThanOrEqual(0);
        expect(shift).toBeLessThanOrEqual(MONTH_MAX_SHIFT);
      }
    });
  });
});
