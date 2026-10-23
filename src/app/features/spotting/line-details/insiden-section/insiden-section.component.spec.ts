import { CUSTOM_ELEMENTS_SCHEMA, Component, provideZonelessChangeDetection } from "@angular/core";
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  INSIDEN_INCIDENTS_QUERY,
  LINE_INCIDENT_IDS_QUERY,
  type CalendarIncident,
  type LineIncidentRef,
} from "../../../insiden/data/insiden.queries";
import { IncidentCardComponent } from "../../../insiden/incident-card/incident-card.component";
import type { IncidentIdsFilter } from "./insiden-section.util";
import { InsidenSectionComponent } from "./insiden-section.component";

@Component({ selector: "app-route-stub", template: "" })
class RouteStub {}

/** `count` resolved incidents on consecutive days: id "1" is the oldest, id `count` the newest. */
function refs(count: number): LineIncidentRef[] {
  return Array.from({ length: count }, (_, index) => {
    const day = `2026-01-${String(index + 1).padStart(2, "0")}`;
    return {
      id: String(index + 1),
      startDatetime: `${day}T08:00:00`,
      endDatetime: `${day}T09:00:00`,
    };
  });
}

/** The ids `filter` matches, in the order of its OR chain. */
function idsOf(filter: IncidentIdsFilter | undefined): string[] {
  return filter ? [filter.id, ...idsOf(filter.OR)] : [];
}

/** Only the card's `incident` input is read back, and the card is an inert element here. */
function fullIncident(id: string): CalendarIncident {
  return { id } as unknown as CalendarIncident;
}

const isRefsRead = (request: { body?: { query?: string } | null }): boolean =>
  request.body?.query === LINE_INCIDENT_IDS_QUERY;
const isCardsRead = (request: { body?: { query?: string } | null }): boolean =>
  request.body?.query === INSIDEN_INCIDENTS_QUERY;

describe("InsidenSectionComponent", () => {
  let fixture: ComponentFixture<InsidenSectionComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InsidenSectionComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        provideRouter([{ path: "**", component: RouteStub }]),
      ],
    })
      .overrideComponent(InsidenSectionComponent, {
        // The cards pull in live services; what is under test is which incidents they are handed.
        remove: { imports: [IncidentCardComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    // The refresh beat only reloads while the details route is the active one.
    await TestBed.inject(Router).navigateByUrl("/spotting/4/details/insiden");
    fixture = TestBed.createComponent(InsidenSectionComponent);
    fixture.componentRef.setInput("lineId", "4");
    fixture.detectChanges();
    TestBed.tick();
  });

  afterEach(() => {
    httpMock.verify();
  });

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  function cardIds(): string[] {
    return [...root().querySelectorAll("app-incident-card")].map(
      (card) => (Reflect.get(card, "incident") as CalendarIncident).id,
    );
  }

  function showMoreButton(): HTMLButtonElement | null {
    return root().querySelector<HTMLButtonElement>('[data-testid="show-more-incidents"]');
  }

  /** The cards read once it is sent (it follows the ids read's answer). */
  async function nextCardsRead(): Promise<TestRequest> {
    const found: TestRequest[] = [];
    await vi.waitFor(() => {
      fixture.detectChanges();
      found.push(...httpMock.match(isCardsRead));
      if (found.length === 0) {
        throw new Error("no cards read yet");
      }
    });
    expect(found).toHaveLength(1);
    return found[0];
  }

  /** Answers a cards read with every incident it asks for, in its order. */
  async function answerCards(read: TestRequest): Promise<void> {
    read.flush({
      data: { calendarIncidents: idsOf(read.request.body.variables.filters).map(fullIncident) },
    });
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function bootWith(lineRefs: LineIncidentRef[]): Promise<TestRequest> {
    const read = httpMock.expectOne(isRefsRead);
    expect(read.request.body.variables).toEqual({ lineId: "4" });
    read.flush({ data: { calendarIncidents: lineRefs } });
    return nextCardsRead();
  }

  it("reads the line's incidents by id, then the full incidents of the first ten only", async () => {
    const cards = await bootWith(refs(25));

    // Newest first: 25 down to 16.
    const firstPage = ["25", "24", "23", "22", "21", "20", "19", "18", "17", "16"];
    expect(idsOf(cards.request.body.variables.filters)).toEqual(firstPage);
    await answerCards(cards);

    expect(cardIds()).toEqual(firstPage);
    expect(showMoreButton()?.textContent?.trim()).toBe("Show more (15 left)");
  });

  it("adds a page with Show more and keeps the cards on screen while it loads", async () => {
    await answerCards(await bootWith(refs(25)));
    const firstCard = root().querySelector("app-incident-card");

    showMoreButton()?.click();
    const secondRead = await nextCardsRead();
    expect(idsOf(secondRead.request.body.variables.filters)).toHaveLength(20);
    // The first page stays, the second waits behind skeletons.
    expect(cardIds()).toHaveLength(10);
    expect(root().querySelector("app-incident-card")).toBe(firstCard);
    expect(root().querySelectorAll('[data-testid="incident-card-loading"]')).toHaveLength(10);

    await answerCards(secondRead);
    expect(cardIds()).toHaveLength(20);
    expect(root().querySelector("app-incident-card")).toBe(firstCard);
    expect(showMoreButton()?.textContent?.trim()).toBe("Show more (5 left)");

    showMoreButton()?.click();
    await answerCards(await nextCardsRead());
    expect(cardIds()).toHaveLength(25);
    expect(showMoreButton()).toBeNull();
  });

  it("lists an ongoing incident first", async () => {
    const lineRefs = refs(3);
    lineRefs[0] = { ...lineRefs[0], endDatetime: null };
    const cards = await bootWith(lineRefs);

    expect(idsOf(cards.request.body.variables.filters)).toEqual(["1", "3", "2"]);
    await answerCards(cards);
    expect(showMoreButton()).toBeNull();
  });

  it("says so for a line with no incidents, and reads no cards", async () => {
    httpMock.expectOne(isRefsRead).flush({ data: { calendarIncidents: [] } });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(httpMock.match(isCardsRead)).toHaveLength(0);
    expect(root().textContent).toContain("No incidents recorded for this line.");
  });

  it("refreshes every 2 minutes by default, and a refresh reads both again", async () => {
    await answerCards(await bootWith(refs(3)));

    const select = root().querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("120000");

    [...root().querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Refresh now"))
      ?.click();
    TestBed.tick();
    httpMock.expectOne(isRefsRead).flush({ data: { calendarIncidents: refs(3) } });
    httpMock.expectOne(isCardsRead).flush({
      data: { calendarIncidents: ["3", "2", "1"].map(fullIncident) },
    });
    await fixture.whenStable();
  });
});
