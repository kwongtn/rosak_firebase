import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideZonelessChangeDetection, signal } from "@angular/core";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mytInstant, naiveMyt, SPEC_ZONES } from "../../../../testing/naive-myt";
import { AuthService } from "../../../core/auth/auth.service";
import { GraphQLClient } from "../../../core/graphql/graphql-client";
import { ImageUploadService } from "../../../core/upload/image-upload.service";
import type { ImageFile } from "../../../core/upload/image-file";
import { ToastService } from "../../../ui/toast/toast.service";
import { IncidentSheetService } from "../data/incident-sheet.service";
import { toLocalDateTimeLabel } from "../data/incident-link-line.util";
import { LinkSheetService } from "../data/link-sheet.service";
import {
  PUBLIC_SOCIAL_MEDIA_LINKS_QUERY,
  PublicSocialMediaLink,
} from "../data/social-links.queries";
import {
  CALENDAR_INCIDENT_HISTORY_QUERY,
  INSIDEN_INCIDENTS_QUERY,
  REQUEST_CHRONOLOGY_DELETION_MUTATION,
} from "../data/insiden.queries";
import type { CalendarIncident, CalendarIncidentLinks } from "../data/insiden.queries";
import { IncidentCardComponent } from "./incident-card.component";

function makeLinkEdge(
  id: string,
  overrides: Partial<PublicSocialMediaLink> = {},
): CalendarIncidentLinks["edges"][number] {
  return {
    node: {
      id,
      url: `https://news.example.com/posts/${id}`,
      title: "",
      created: "2026-08-01T10:30:00Z",
      completed: false,
      status: "LIVE",
      voteScore: 0,
      userVote: 0,
      voteBreakdown: { upvotes: 0, downvotes: 0 },
      lines: [],
      vehicles: [],
      stations: [],
      ...overrides,
    },
    cursor: `cursor-${id}`,
  };
}

/** Field names selected on the node of INSIDEN_INCIDENTS_QUERY's nested `links(first: 10)`
 *  sub-select, read straight out of the document. The scan is brace-matched, so the sibling
 *  `cursor` / `pageInfo` selections cannot leak in, and the bare-identifier regex drops the
 *  explanatory `#` comment lines.
 *
 *  Why bother parsing the document instead of hand-writing a node: a fixture shaped by THIS
 *  list is exactly what the server can send back for page 1, so dropping a field from the
 *  sub-select also drops it from the fixture. The display assertion then goes red on its own
 *  — rather than a hand-written fixture that keeps inventing data the query never requests,
 *  which is precisely how "page 1 labels by submission time, continuation pages by event
 *  time" stayed invisible. */
function nestedLinksNodeSelection(): string[] {
  const doc = INSIDEN_INCIDENTS_QUERY;
  const linksAt = doc.indexOf("links(first: 10)");
  if (linksAt < 0) {
    throw new Error("INSIDEN_INCIDENTS_QUERY has no nested links(first: 10) sub-select");
  }
  const nodeOpen = doc.indexOf("node {", linksAt);
  if (nodeOpen < 0) {
    throw new Error("nested links sub-select has no node selection");
  }
  const bodyStart = nodeOpen + "node {".length;
  let depth = 1;
  let cursor = bodyStart;
  while (cursor < doc.length && depth > 0) {
    const ch = doc[cursor];
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
    }
    cursor++;
  }
  return doc
    .slice(bodyStart, cursor - 1)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(line));
}

/** The field names selected on the node of the ROOT publicSocialMediaLinks query — the document
 *  this card's continuation pages come from, and the second half of its two-document link list.
 *  Parsed (not substring-matched) because that document explains the flat decision in a `#` comment
 *  that names `sublinks`, so a raw `toContain` would match the explanation. Duplicated from the
 *  flat tabs' specs on purpose: each flat host pins the shared document from its own suite. */
function publicLinkNodeSelection(): string[] {
  const doc = PUBLIC_SOCIAL_MEDIA_LINKS_QUERY;
  const nodeOpen = doc.indexOf("node {");
  if (nodeOpen < 0) {
    throw new Error("PUBLIC_SOCIAL_MEDIA_LINKS_QUERY has no node selection");
  }
  const bodyStart = nodeOpen + "node {".length;
  let depth = 1;
  let cursor = bodyStart;
  while (cursor < doc.length && depth > 0) {
    const ch = doc[cursor];
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
    }
    cursor++;
  }
  return doc
    .slice(bodyStart, cursor - 1)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(line));
}

function makeIncident(overrides: Partial<CalendarIncident> = {}): CalendarIncident {
  return {
    id: "42",
    title: "LRT line down",
    brief: "Service suspended",
    details: "",
    severity: "MAJOR",
    startDatetime: "2026-08-01T08:00:00Z",
    // Non-null so the component's ongoing-timer afterNextRender branch is skipped in tests.
    endDatetime: "2026-08-01T10:00:00Z",
    hasDetails: false,
    impactFactor: 0,
    longTerm: false,
    inaccurate: false,
    status: "LIVE",
    lastUpdated: "2026-08-01T09:00:00Z",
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

describe("IncidentCardComponent edit affordance", () => {
  let fixture: ComponentFixture<IncidentCardComponent>;
  let sheet: IncidentSheetService;
  let isLoggedIn: ReturnType<typeof signal<boolean>>;
  let isAdmin: ReturnType<typeof signal<boolean>>;
  let user: ReturnType<typeof signal<{ uid: string } | null>>;

  beforeEach(async () => {
    isLoggedIn = signal(true);
    isAdmin = signal(false);
    user = signal({ uid: "abcdef12-3456-7890-abcd-ef1234567890" });

    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: { user, isLoggedIn, isAdmin },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn().mockResolvedValue({}) } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    }).compileComponents();

    sheet = TestBed.inject(IncidentSheetService);
    vi.spyOn(sheet, "open");
    fixture = TestBed.createComponent(IncidentCardComponent);
    fixture.componentRef.setInput("incident", makeIncident());
    await fixture.whenStable();
  });

  function editButton(): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector(
      '[data-testid="edit-incident"]',
    ) as HTMLButtonElement | null;
  }

  it("shows the edit button for a LIVE incident to a logged-in user", () => {
    fixture.detectChanges();
    expect(editButton()).not.toBeNull();
  });

  it("hides the edit button when logged out", () => {
    isLoggedIn.set(false);
    fixture.detectChanges();
    expect(editButton()).toBeNull();
  });

  it("hides the edit button when the host passes editActionEnabled=false", () => {
    fixture.componentRef.setInput("editActionEnabled", false);
    fixture.detectChanges();
    expect(editButton()).toBeNull();
  });

  it("hides the edit button for a non-author, non-admin on a pending incident", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        status: "PENDING_APPROVAL",
        user: { shortId: "zzzzzzzz" },
      }),
    );
    fixture.detectChanges();
    expect(editButton()).toBeNull();
  });

  it("shows the edit button for the author on a pending incident", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        status: "PENDING_APPROVAL",
        user: { shortId: "abcdef12" },
      }),
    );
    fixture.detectChanges();
    expect(editButton()).not.toBeNull();
  });

  it("opens the incident sheet with the incident on click", () => {
    fixture.detectChanges();
    editButton()?.click();
    expect(sheet.open).toHaveBeenCalledWith(fixture.componentInstance.incident());
  });
});

describe("IncidentCardComponent chronology status & votes", () => {
  let fixture: ComponentFixture<IncidentCardComponent>;

  function tagsWithText(text: string): HTMLElement[] {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("span")).filter(
      (el): el is HTMLElement => el.textContent?.trim() === text,
    );
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: { user: signal(null), isLoggedIn: signal(true), isAdmin: signal(false) },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn().mockResolvedValue({}) } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(IncidentCardComponent);
  });

  it("renders a Pending Approval tag on a pending_approval chronology row", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        chronologies: [
          {
            id: "chr-1",
            order: 0,
            indicator: "BLUE",
            datetime: "2026-08-01T08:00:00Z",
            content: "Halt at KL Sentral",
            sourceUrl: null,
            status: "PENDING_APPROVAL",
            voteScore: 3,
            voteBreakdown: { upvotes: 4, downvotes: 1 },
            userVote: 0,
          },
        ],
      }),
    );
    fixture.detectChanges();

    expect(tagsWithText("Pending Approval").length).toBe(1);
    expect(
      fixture.nativeElement.querySelector('[aria-label="Vote on this chronology"]'),
    ).not.toBeNull();
  });

  it("renders a Pending Deletion tag in both status casings and leaves live rows untagged", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        chronologies: [
          {
            id: "chr-1",
            order: 0,
            indicator: "RED",
            datetime: "2026-08-01T08:00:00Z",
            content: "Marked for deletion",
            sourceUrl: null,
            status: "pending_deletion",
          },
          {
            id: "chr-2",
            order: 1,
            indicator: "GREEN",
            datetime: "2026-08-01T09:00:00Z",
            content: "Fixed",
            sourceUrl: null,
            status: "LIVE",
          },
        ],
      }),
    );
    fixture.detectChanges();

    expect(tagsWithText("Pending Deletion").length).toBe(1);
    expect(tagsWithText("Pending Approval")).toHaveLength(0);
  });

  it("renders no vote buttons when chronologies carry no backend id (default timeline)", () => {
    fixture.componentRef.setInput("incident", makeIncident());
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[aria-label="Vote on this chronology"]'),
    ).toBeNull();
  });
});

describe("IncidentCardComponent chronology deletion request", () => {
  let fixture: ComponentFixture<IncidentCardComponent>;
  let requestMock: ReturnType<typeof vi.fn>;
  let toast: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };
  let isLoggedIn: ReturnType<typeof signal<boolean>>;
  let isAdmin: ReturnType<typeof signal<boolean>>;

  const liveChronology = {
    id: "chr-1",
    order: 0,
    indicator: "BLUE" as const,
    datetime: "2026-08-01T08:00:00Z",
    content: "Halt at KL Sentral",
    sourceUrl: null,
    status: "LIVE" as const,
  };

  beforeEach(async () => {
    requestMock = vi.fn().mockResolvedValue({ requestChronologyDeletion: { ok: true } });
    toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    isLoggedIn = signal(true);
    isAdmin = signal(false);

    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: {
            user: signal({ uid: "abcdef12-3456-7890-abcd-ef1234567890" }),
            isLoggedIn,
            isAdmin,
          },
        },
        { provide: GraphQLClient, useValue: { request: requestMock } },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(IncidentCardComponent);
    fixture.componentRef.setInput(
      "incident",
      makeIncident({ status: "LIVE", chronologies: [liveChronology] }),
    );
    await fixture.whenStable();
  });

  function requestButtons(): HTMLButtonElement[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="request-chronology-deletion"]'),
    ) as HTMLButtonElement[];
  }

  function tagsWithText(text: string): HTMLElement[] {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("span")).filter(
      (el): el is HTMLElement => el.textContent?.trim() === text,
    );
  }

  it("shows the affordance on a LIVE chronology row to a logged-in viewer", () => {
    fixture.detectChanges();
    expect(requestButtons()).toHaveLength(1);
  });

  it("hides the affordance when logged out", () => {
    isLoggedIn.set(false);
    fixture.detectChanges();
    expect(requestButtons()).toHaveLength(0);
  });

  it("hides the affordance for a non-editable parent (console host opt-out)", () => {
    fixture.componentRef.setInput("editActionEnabled", false);
    fixture.detectChanges();
    expect(requestButtons()).toHaveLength(0);
  });

  it("hides the affordance on non-LIVE rows (pending approval / already flagged)", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        status: "LIVE",
        chronologies: [
          { ...liveChronology, status: "PENDING_APPROVAL" },
          { ...liveChronology, status: "PENDING_DELETION" },
        ],
      }),
    );
    fixture.detectChanges();
    expect(requestButtons()).toHaveLength(0);
    expect(tagsWithText("Pending Approval")).toHaveLength(1);
    expect(tagsWithText("Pending Deletion")).toHaveLength(1);
  });

  it("fires the request mutation and flips the row to Pending Deletion locally", async () => {
    fixture.detectChanges();
    requestButtons()[0].click();

    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));
    const [mutation, vars] = requestMock.mock.calls[0];
    expect(mutation).toBe(REQUEST_CHRONOLOGY_DELETION_MUTATION);
    expect(vars).toEqual({ chronologyId: "chr-1" });
    await vi.waitFor(() => expect(tagsWithText("Pending Deletion")).toHaveLength(1));
    expect(requestButtons()).toHaveLength(0);
    expect(toast.success).toHaveBeenCalled();
  });

  it("toasts the backend error verbatim and keeps the row untouched on failure", async () => {
    requestMock.mockRejectedValueOnce(
      new Error("Only LIVE chronologies can be marked for deletion"),
    );
    fixture.detectChanges();
    requestButtons()[0].click();

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't request deletion",
        "Only LIVE chronologies can be marked for deletion",
      ),
    );
    expect(tagsWithText("Pending Deletion")).toHaveLength(0);
  });
});

interface TestableCard {
  loadMoreLinks(): Promise<void>;
  loadHistory(): Promise<void>;
}

function asTestableCard(fixture: ComponentFixture<IncidentCardComponent>): TestableCard {
  return fixture.componentInstance as unknown as TestableCard;
}

describe("IncidentCardComponent incident links", () => {
  let fixture: ComponentFixture<IncidentCardComponent>;
  let linkSheet: LinkSheetService;
  let requestMock: ReturnType<typeof vi.fn>;
  let isLoggedIn: ReturnType<typeof signal<boolean>>;

  const linksPayload: CalendarIncidentLinks = {
    edges: [makeLinkEdge("live-1"), makeLinkEdge("pending-1", { status: "PENDING_APPROVAL" })],
    pageInfo: { hasNextPage: false, endCursor: "cursor-live-1" },
  };

  beforeEach(async () => {
    isLoggedIn = signal(true);
    requestMock = vi.fn().mockResolvedValue({});

    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: { user: signal({ uid: "abcdef12" }), isLoggedIn, isAdmin: signal(false) },
        },
        { provide: GraphQLClient, useValue: { request: requestMock } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    }).compileComponents();

    linkSheet = TestBed.inject(LinkSheetService);
    vi.spyOn(linkSheet, "open");
    fixture = TestBed.createComponent(IncidentCardComponent);
    fixture.componentRef.setInput("incident", makeIncident({ links: linksPayload }));
    await fixture.whenStable();
    fixture.detectChanges();
  });

  function linkLines(): HTMLAnchorElement[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="incident-link-line"]'),
    ) as HTMLAnchorElement[];
  }

  it("renders link rows in the spec format with new-tab hyperlinks", () => {
    const rows = linkLines();
    expect(rows).toHaveLength(2);

    const first = rows[0];
    expect(first.getAttribute("href")).toBe("https://news.example.com/posts/live-1");
    expect(first.getAttribute("target")).toBe("_blank");
    expect(first.getAttribute("rel")).toContain("noopener");
    expect(first.textContent).toMatch(/\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\]/);
  });

  it("renders the favicon and the bold-domain / paler-remainder split", () => {
    const favicon = fixture.nativeElement.querySelector(
      'img[src^="https://www.google.com/s2/favicons"]',
    );
    expect(favicon).not.toBeNull();
    expect(favicon?.getAttribute("src")).toContain("news.example.com");
    expect(favicon?.getAttribute("alt")).toBe("");
    expect(
      fixture.nativeElement.querySelector('a [class*="font-semibold"]')?.textContent,
    ).toContain("news.example.com");
    expect(fixture.nativeElement.textContent).toContain("/posts/live-1");
  });

  it("shows the pending icon + tooltip on user-submitted rows only", () => {
    const tooltip = fixture.nativeElement.querySelector('[aria-label="Pending approval"]');
    expect(tooltip).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain("Pending approval");
    expect(fixture.nativeElement.querySelectorAll('[aria-label="Pending approval"]')).toHaveLength(
      1,
    );
  });

  it("offers Add link to a logged-in user and opens the sheet with the incident context", () => {
    const add: HTMLButtonElement | null = fixture.nativeElement.querySelector(
      '[data-testid="add-incident-link"]',
    );
    expect(add).not.toBeNull();
    add?.click();
    expect(linkSheet.open).toHaveBeenCalledWith({
      incidentId: "42",
      incidentTitle: "LRT line down",
    });
  });

  it("hides Add link when logged out or on a host that opts out (console)", () => {
    isLoggedIn.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="add-incident-link"]')).toBeNull();

    isLoggedIn.set(true);
    fixture.componentRef.setInput("editActionEnabled", false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="add-incident-link"]')).toBeNull();
  });

  it("loads continuation pages through the root query with the nested page cursor", async () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        links: { ...linksPayload, pageInfo: { hasNextPage: true, endCursor: "cursor-live-1" } },
      }),
    );
    await fixture.whenStable();
    requestMock.mockResolvedValueOnce({
      publicSocialMediaLinks: {
        edges: [makeLinkEdge("page-2-1")],
        pageInfo: { hasNextPage: false, endCursor: "cursor-page-2-1" },
      },
    });

    await asTestableCard(fixture).loadMoreLinks();

    expect(requestMock).toHaveBeenCalledWith(
      PUBLIC_SOCIAL_MEDIA_LINKS_QUERY,
      {
        first: 10,
        // Forwarded verbatim — the nested connection mints the same (occurredAt, id) keyset as the
        // root query, so no re-derivation happens here (and `collapseThreads` stays unsent so the
        // card's list is flat and complete).
        after: "cursor-live-1",
        incidentId: "42",
      },
      undefined,
      { anonymous: true },
    );
    fixture.detectChanges();
    expect(linkLines()).toHaveLength(3);
  });

  it("prints the event time, not the submission time, on a row that carries occurredAt", async () => {
    // Naive local wall time, exactly as the backend serializes it (USE_TZ = False) — so the
    // expected label is derived with the same helper rather than a hand-rolled formatter.
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        links: {
          edges: [
            makeLinkEdge("ev", {
              created: "2026-08-01T10:30:00",
              occurredAt: "2026-08-01T07:15:00",
            }),
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const text = linkLines()[0].textContent ?? "";
    expect(text).toContain(`[${toLocalDateTimeLabel("2026-08-01T07:15:00")}]`);
    expect(text).not.toContain(`[${toLocalDateTimeLabel("2026-08-01T10:30:00")}]`);
  });

  it("selects occurredAt on the nested links node, keeping created as its fallback", () => {
    // The QUERY-side pin. Page 1 of this list arrives through the nested sub-select while the
    // continuation pages appended under it come from PUBLIC_SOCIAL_MEDIA_LINKS_QUERY; both
    // have to carry the event instant or the one list labels its top 10 rows by submission
    // time and every row below by event time.
    const selected = nestedLinksNodeSelection();
    expect(selected).toContain("occurredAt");
    // Not a duplicate: `incidentLinkLine` reads `occurredAt ?? created`, so dropping `created`
    // would blank the timestamp on rows that predate the occurred_at column.
    expect(selected).toContain("created");
  });

  it("labels a first-page row by event time on a payload shaped by that sub-select", async () => {
    // A link reported hours after the event it documents. The node is assembled from ONLY the
    // fields the document actually selects, so this reproduces the real page-1 payload — and
    // if `occurredAt` is ever dropped from the sub-select it vanishes here too, the row
    // falls back to `created`, and the assertion below fails.
    const selected = nestedLinksNodeSelection();
    const node: PublicSocialMediaLink = {
      ...makeLinkEdge("ev", { created: "2026-08-01T10:30:00" }).node,
      ...(selected.includes("occurredAt") ? { occurredAt: "2026-08-01T07:15:00" } : {}),
    };
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        links: {
          edges: [{ node, cursor: "cursor-ev" }],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const text = linkLines()[0].textContent ?? "";
    // Naive local wall time as the backend serializes it (USE_TZ = False) — the expected label
    // goes through the same helper rather than a hand-rolled formatter, and nothing here
    // normalises the instant.
    expect(text).toContain(`[${toLocalDateTimeLabel("2026-08-01T07:15:00")}]`);
    expect(text).not.toContain(`[${toLocalDateTimeLabel("2026-08-01T10:30:00")}]`);
  });

  it("falls back to the submission time on a row without occurredAt", async () => {
    // The documented `occurredAt ?? created` fallback: still required for rows/hosts that
    // carry no event time, which is exactly why `created` stays in the sub-select.
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        links: {
          edges: [makeLinkEdge("no-event-time", { created: "2026-08-01T10:30:00" })],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(linkLines()[0].textContent).toContain(
      `[${toLocalDateTimeLabel("2026-08-01T10:30:00")}]`,
    );
  });

  it("starts its continuation pages over when a list refresh hands it a new payload", async () => {
    const withMore = () =>
      makeIncident({
        links: { ...linksPayload, pageInfo: { hasNextPage: true, endCursor: "cursor-live-1" } },
      });
    fixture.componentRef.setInput("incident", withMore());
    await fixture.whenStable();
    requestMock.mockResolvedValueOnce({
      publicSocialMediaLinks: {
        edges: [makeLinkEdge("page-2-1")],
        pageInfo: { hasNextPage: false, endCursor: "cursor-page-2-1" },
      },
    });
    await asTestableCard(fixture).loadMoreLinks();
    fixture.detectChanges();
    expect(linkLines()).toHaveLength(3);

    // Same incident, refreshed payload: page 2 was read after the OLD first page, so it goes.
    fixture.componentRef.setInput("incident", withMore());
    fixture.detectChanges();
    expect(linkLines()).toHaveLength(2);

    // And the next page continues from the new payload's cursor, not page 2's.
    requestMock.mockResolvedValueOnce({
      publicSocialMediaLinks: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    });
    await asTestableCard(fixture).loadMoreLinks();
    expect(requestMock.mock.calls.at(-1)?.[1]).toMatchObject({ after: "cursor-live-1" });
  });

  it("swaps the sentinel for an inline retry when a continuation page fails", async () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        links: { ...linksPayload, pageInfo: { hasNextPage: true, endCursor: "cursor-live-1" } },
      }),
    );
    await fixture.whenStable();
    requestMock.mockRejectedValueOnce(new Error("links unavailable"));
    await asTestableCard(fixture).loadMoreLinks();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="retry-card-links"]')).not.toBeNull();
  });

  /* ---- flat-host regression (plan F5): the in-card conversation affordance must not leak here - */

  it("renders the link list with no conversation chip, no chevron and no card at all", async () => {
    // This surface does not host `app-link-card`: its rows are the compact
    // `[datetime] favicon title` anchors, so the card's in-card "N links" affordance has no host to
    // render in. The row below is deliberately a CONVERSATION ROOT carrying a real descendant count
    // (3, which a naive read would print as "4 links") — the chip must still be absent, because this
    // list shows every link tagged to the incident as its own row and offers no expansion.
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        links: {
          edges: [
            makeLinkEdge("root", { parentId: null, isThreadRoot: true, sublinkCount: 3 }),
            makeLinkEdge("live-1"),
            makeLinkEdge("pending-1", { status: "PENDING_APPROVAL" }),
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(linkLines()).toHaveLength(3);
    expect(root.querySelectorAll("app-link-card")).toHaveLength(0);
    expect(root.querySelectorAll("app-link-thread")).toHaveLength(0);
    expect(root.querySelector('[data-testid="link-thread-size"]')).toBeNull();
    expect(root.querySelector('[data-testid="link-thread-toggle"]')).toBeNull();
  });

  it("stays flat on BOTH of its link documents: no sublinks selection on either", () => {
    // This list is assembled from two documents, so "flat" has to be true of each of them — the
    // page-1 sub-select AND the root query its continuation pages come from (the same
    // two-document hazard the occurredAt/created pair already documents, one field over).
    // Read off the documents rather than hand-copied: `PUBLIC_SOCIAL_MEDIA_LINKS_QUERY` discusses
    // `sublinks` in a `#` comment, so a substring assertion would match the explanation.
    const nested = nestedLinksNodeSelection();
    expect(nested).not.toContain("sublinks");
    // The nested sub-select carries no tree field at all — not even the scalars — so a row that IS
    // a conversation root still arrives here with no count for anything to gate on. That is the
    // cheapest place in the app to keep flat: seven fields, no tree, nothing to expand.
    expect(nested).not.toContain("sublinkCount");
    expect(nested).not.toContain("parentId");
    expect(nested).not.toContain("isThreadRoot");
    // …and it still keeps the occurredAt/created pair, whose absence is what made this list label
    // its top ten rows by one instant and its rows below by another.
    expect(nested).toContain("occurredAt");
    expect(nested).toContain("created");

    const continuation = publicLinkNodeSelection();
    expect(continuation).not.toContain("sublinks");
    expect(continuation).toContain("sublinkCount");
  });
});

describe("IncidentCardComponent photo preview & inline add", () => {
  let fixture: ComponentFixture<IncidentCardComponent>;

  function makePhoto(id: string, url: string): CalendarIncident["medias"][number] {
    return {
      id,
      file: { url },
      width: 1200,
      height: 800,
      uploader: { nickname: "spotter123" },
    };
  }

  function expandPhotos(): void {
    const toggle = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll("button"),
    ).find((b) => b.textContent?.includes("Photos")) as HTMLButtonElement | undefined;
    toggle?.click();
    fixture.detectChanges();
  }

  function photoGrid(): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="incident-photo-grid"]',
    );
  }

  function thumbnails(): HTMLElement[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="incident-photo-thumbnail"]',
      ),
    );
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: { user: signal(null), isLoggedIn: signal(true), isAdmin: signal(false) },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn().mockResolvedValue({}) } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
        { provide: ImageUploadService, useValue: { addToQueue: vi.fn() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(IncidentCardComponent);
  });

  it("renders photo thumbnails as in-page buttons (no new-tab anchors) in the photos grid", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        medias: [
          makePhoto("m1", "https://cdn.example.com/m1.jpg"),
          makePhoto("m2", "https://cdn.example.com/m2.jpg"),
        ],
      }),
    );
    fixture.detectChanges();
    expandPhotos();

    const grid = photoGrid();
    expect(grid).not.toBeNull();
    expect(thumbnails()).toHaveLength(2);
    expect(grid?.querySelectorAll("a[href]")).toHaveLength(0);
  });

  it("opens the gallery MediaViewerComponent in the same page on thumbnail click", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({ medias: [makePhoto("m1", "https://cdn.example.com/m1.jpg")] }),
    );
    fixture.detectChanges();
    expandPhotos();

    thumbnails()[0].click();
    fixture.detectChanges();

    const viewer = fixture.nativeElement.querySelector("app-media-viewer") as HTMLElement | null;
    expect(viewer).not.toBeNull();
    const img = viewer?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("https://cdn.example.com/m1.jpg");
    expect(viewer?.textContent).toContain("spotter123");

    (viewer?.querySelector('button[aria-label="Close"]') as HTMLButtonElement | null)?.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("app-media-viewer")).toBeNull();
  });

  it("closes the viewer when a list refresh replaces the payload", () => {
    const withPhoto = () =>
      makeIncident({ medias: [makePhoto("m1", "https://cdn.example.com/m1.jpg")] });
    fixture.componentRef.setInput("incident", withPhoto());
    fixture.detectChanges();
    expandPhotos();
    thumbnails()[0].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("app-media-viewer")).not.toBeNull();

    fixture.componentRef.setInput("incident", withPhoto());
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector("app-media-viewer")).toBeNull();
  });

  it("opens the viewer for a photo whose uploader the backend hides, with no uploader row", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        medias: [{ ...makePhoto("m1", "https://cdn.example.com/m1.jpg"), uploader: null }],
      }),
    );
    fixture.detectChanges();
    expandPhotos();

    thumbnails()[0].click();
    fixture.detectChanges();

    const viewer = fixture.nativeElement.querySelector("app-media-viewer") as HTMLElement | null;
    expect(viewer?.querySelector("img")?.getAttribute("src")).toBe(
      "https://cdn.example.com/m1.jpg",
    );
    expect(viewer?.textContent).not.toContain("Uploaded by");
  });

  it("keeps Add Photo as an inline cell inside the same grid flow, not a separate section", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({ medias: [makePhoto("m1", "https://cdn.example.com/m1.jpg")] }),
    );
    fixture.detectChanges();
    expandPhotos();

    const grid = photoGrid();
    const addCell = grid?.querySelector('button[aria-label="Add photo"]') as HTMLElement | null;
    expect(addCell).not.toBeNull();
    expect(addCell?.className).toContain("size-20");
  });

  it("leaves the upload pipeline untouched: pending photos still queue with the incident id", () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({ medias: [makePhoto("m1", "https://cdn.example.com/m1.jpg")] }),
    );
    fixture.detectChanges();
    expandPhotos();

    const pendingPhotos = (
      fixture.componentInstance as unknown as {
        pendingPhotos: ReturnType<typeof signal<ImageFile[]>>;
      }
    ).pendingPhotos;
    const file = new File(["x"], "photo.jpg", { type: "image/jpeg" });
    pendingPhotos.set([{ file, toCompress: false, isCompressed: true }]);
    fixture.detectChanges();

    const uploadButton = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll("button"),
    ).find((b) => b.textContent?.includes("Upload 1 photo")) as HTMLButtonElement | undefined;
    expect(uploadButton).not.toBeNull();
    uploadButton?.click();

    const uploadService = TestBed.inject(ImageUploadService);
    expect(uploadService.addToQueue).toHaveBeenCalledWith(
      "42",
      { file, toCompress: false, isCompressed: true },
      "INCIDENT_CALENDAR_INCIDENT",
    );
    expect(pendingPhotos()).toHaveLength(0);
  });
});

describe("IncidentCardComponent history line", () => {
  let fixture: ComponentFixture<IncidentCardComponent>;
  let requestMock: ReturnType<typeof vi.fn>;
  let isLoggedIn: ReturnType<typeof signal<boolean>>;
  let toast: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };

  const updatedEntry = {
    timestamp: "2026-08-01T09:30:00",
    actor: "alice",
    changeType: "updated" as const,
    changedFields: ["title", "brief"],
  };

  beforeEach(async () => {
    isLoggedIn = signal(true);
    requestMock = vi.fn().mockResolvedValue({ calendarIncidentHistory: [updatedEntry] });
    toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        // No provideMarkdown(): the details area renders <markdown> with the card's own
        // MarkdownService, which is what keeps ngx-markdown out of the initial bundle.
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: {
            user: signal({ uid: "abcdef12" }),
            isLoggedIn,
            isAdmin: signal(false),
          },
        },
        { provide: GraphQLClient, useValue: { request: requestMock } },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(IncidentCardComponent);
    fixture.componentRef.setInput("incident", makeIncident({ hasDetails: true }));
    await fixture.whenStable();
    fixture.detectChanges();
  });

  function detailsToggle(): HTMLButtonElement | null {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Show details"),
    ) as HTMLButtonElement | null;
  }

  function historyLine(): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="incident-history-line"]',
    );
  }

  it("fetches the latest entry lazily on expand (limit 1) and not before", async () => {
    expect(requestMock).not.toHaveBeenCalled();
    expect(historyLine()).toBeNull();

    detailsToggle()?.click();
    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));
    const [query, vars, headers] = requestMock.mock.calls[0];
    expect(query).toBe(CALENDAR_INCIDENT_HISTORY_QUERY);
    expect(vars).toEqual({ id: "42", limit: 1 });
    // The token is the auth interceptor's: the call carries no headers.
    expect(headers).toBeUndefined();

    await vi.waitFor(() => expect(historyLine()).not.toBeNull());
  });

  it("renders the latest updated entry as one line with readable changed fields", async () => {
    detailsToggle()?.click();
    await vi.waitFor(() => expect(historyLine()).not.toBeNull());
    expect(historyLine()?.textContent?.trim()).toBe(
      "Last updated Aug 1, 2026 09:30 by alice — changed: title, brief",
    );
  });

  it("renders a creation record as 'Created … by …'", async () => {
    requestMock.mockResolvedValueOnce({
      calendarIncidentHistory: [
        {
          timestamp: "2026-08-01T08:00:00",
          actor: "bob",
          changeType: "created",
          changedFields: ["created"],
        },
      ],
    });
    detailsToggle()?.click();
    await vi.waitFor(() =>
      expect(historyLine()?.textContent?.trim()).toBe("Created Aug 1, 2026 08:00 by bob"),
    );
  });

  it("renders 'system' when the actor is null", async () => {
    requestMock.mockResolvedValueOnce({
      calendarIncidentHistory: [
        {
          timestamp: "2026-08-01T09:30:00",
          actor: null,
          changeType: "updated",
          changedFields: ["title"],
        },
      ],
    });
    detailsToggle()?.click();
    await vi.waitFor(() =>
      expect(historyLine()?.textContent?.trim()).toBe(
        "Last updated Aug 1, 2026 09:30 by system — changed: title",
      ),
    );
  });

  it("never queries and hides the line for a logged-out viewer", async () => {
    isLoggedIn.set(false);
    fixture.detectChanges();
    detailsToggle()?.click();
    await fixture.whenStable();
    expect(requestMock).not.toHaveBeenCalled();
    expect(historyLine()).toBeNull();
  });

  it("hides the line without toast/retry chrome when the request fails", async () => {
    requestMock.mockRejectedValueOnce(new Error("unauthenticated"));
    await asTestableCard(fixture).loadHistory();
    fixture.detectChanges();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(historyLine()).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("refetches for a new incident id while still expanded and drops the old line", async () => {
    detailsToggle()?.click();
    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));

    fixture.componentRef.setInput("incident", makeIncident({ id: "99", hasDetails: true }));
    await fixture.whenStable();
    await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
    expect(requestMock.mock.calls[1][1]).toEqual({ id: "99", limit: 1 });
  });

  it("renders the details as markdown through the card's own MarkdownService", async () => {
    fixture.componentRef.setInput(
      "incident",
      makeIncident({ hasDetails: true, details: "Signal **fault** near KL Sentral" }),
    );
    await fixture.whenStable();

    detailsToggle()?.click();

    await vi.waitFor(() =>
      expect(
        (fixture.nativeElement as HTMLElement).querySelector("markdown strong")?.textContent,
      ).toBe("fault"),
    );
  });

  it("keeps the line on a same-id payload refresh (no re-fetch)", async () => {
    detailsToggle()?.click();
    await vi.waitFor(() => expect(historyLine()).not.toBeNull());

    fixture.componentRef.setInput("incident", makeIncident({ hasDetails: true }));
    await fixture.whenStable();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(historyLine()).not.toBeNull();
  });
});

describe("IncidentCardComponent add to calendar", () => {
  /** The `download` attribute and Blob of every anchor click, in click order. */
  const downloads: { filename: string; blob: Blob }[] = [];
  const urlStatics = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
  const originalStatics = {
    create: urlStatics.createObjectURL,
    revoke: urlStatics.revokeObjectURL,
  };
  let lastBlob: Blob;

  /** jsdom's `Blob` has no `text()`, so read it through a `FileReader`. */
  function readBlobText(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
  }

  /** The logical lines of an iCalendar, folded lines rejoined. */
  function icsLines(ics: string): string[] {
    return ics
      .replace(/\r\n[ \t]/g, "")
      .split("\r\n")
      .filter((line) => line !== "");
  }

  function mount(incident: CalendarIncident): ComponentFixture<IncidentCardComponent> {
    const fixture = TestBed.createComponent(IncidentCardComponent);
    fixture.componentRef.setInput("incident", incident);
    fixture.detectChanges();
    return fixture;
  }

  function calendarButton(
    fixture: ComponentFixture<IncidentCardComponent>,
  ): HTMLButtonElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="add-to-calendar"]',
    );
  }

  beforeEach(async () => {
    downloads.length = 0;
    urlStatics.createObjectURL = vi.fn((blob: Blob) => {
      lastBlob = blob;
      return "blob:fake";
    });
    urlStatics.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: {
      getAttribute(name: string): string | null;
    }) {
      downloads.push({ filename: this.getAttribute("download") ?? "", blob: lastBlob });
    });

    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: { user: signal(null), isLoggedIn: signal(false), isAdmin: signal(false) },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn().mockResolvedValue({}) } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    urlStatics.createObjectURL = originalStatics.create;
    urlStatics.revokeObjectURL = originalStatics.revoke;
    vi.restoreAllMocks();
  });

  it("offers the button to a logged-out reader, because adding to a calendar is read-only", () => {
    const fixture = mount(makeIncident());

    expect(calendarButton(fixture)).not.toBeNull();
    expect(calendarButton(fixture)?.textContent).toContain("Add to calendar");
  });

  it("keeps the button on a host that hides the edit affordances (the console queue)", () => {
    const fixture = TestBed.createComponent(IncidentCardComponent);
    fixture.componentRef.setInput("incident", makeIncident());
    fixture.componentRef.setInput("editActionEnabled", false);
    fixture.detectChanges();

    expect(calendarButton(fixture)).not.toBeNull();
  });

  it("downloads a single-event .ics named for the incident", async () => {
    const fixture = mount(
      makeIncident({
        id: "42",
        startDatetime: "2026-08-01T08:00:00",
        endDatetime: "2026-08-01T10:00:00",
      }),
    );

    calendarButton(fixture)?.click();

    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.filename).toBe("insiden-incident-42.ics");
    expect(downloads[0]?.blob.type).toBe("text/calendar;charset=utf-8");
    const lines = icsLines(await readBlobText(downloads[0]?.blob as Blob));
    expect(lines.filter((line) => line === "BEGIN:VEVENT")).toHaveLength(1);
    expect(lines).toContain("UID:incident-42@community.mlptf.org.my");
    expect(lines).toContain("DTSTART;TZID=Asia/Kuala_Lumpur:20260801T080000");
    expect(lines).toContain("DTEND;TZID=Asia/Kuala_Lumpur:20260801T100000");
    expect(lines).toContain("SUMMARY:LRT line down");
    expect(lines).toContain("DESCRIPTION:Service suspended");
    expect(lines).toContain("URL:https://community.mlptf.org.my/insiden/2026-08-01");
    expect(lines).toContain("STATUS:CONFIRMED");
  });

  it("writes no end time for an ongoing incident", async () => {
    const fixture = mount(
      makeIncident({ startDatetime: "2026-08-01T08:00:00", endDatetime: null }),
    );

    calendarButton(fixture)?.click();

    const ics = await readBlobText(downloads[0]?.blob as Blob);
    expect(ics).not.toContain("DTEND");
    expect(ics).toContain("DTSTART;TZID=Asia/Kuala_Lumpur:20260801T080000");
  });

  it("marks a report still awaiting approval as tentative", async () => {
    const fixture = mount(
      makeIncident({
        startDatetime: "2026-08-01T08:00:00",
        endDatetime: "2026-08-01T10:00:00",
        status: "PENDING_APPROVAL",
      }),
    );

    calendarButton(fixture)?.click();

    expect(await readBlobText(downloads[0]?.blob as Blob)).toContain("STATUS:TENTATIVE");
  });

  it("escapes a title that would otherwise break the calendar", async () => {
    const fixture = mount(
      makeIncident({
        startDatetime: "2026-08-01T08:00:00",
        endDatetime: "2026-08-01T10:00:00",
        title: "Kajang, Sri Petaling; delayed",
      }),
    );

    calendarButton(fixture)?.click();

    expect(icsLines(await readBlobText(downloads[0]?.blob as Blob))).toContain(
      "SUMMARY:Kajang\\, Sri Petaling\\; delayed",
    );
  });
});

describe("IncidentCardComponent station badges", () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { user: signal(null), isLoggedIn: signal(false), isAdmin: signal(false) },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn().mockResolvedValue({}) } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    }).compileComponents();
  });

  it("links each station badge to that station's page, keeping the badge look", () => {
    const fixture = TestBed.createComponent(IncidentCardComponent);
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        stations: [
          { id: "1", displayName: "KL Sentral" },
          { id: "65", displayName: "Abdullah Hukum" },
        ],
      }),
    );
    fixture.detectChanges();

    const badges = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>(
        '[data-testid="incident-station"]',
      ),
    ];
    expect(badges.map((badge) => [badge.textContent?.trim(), badge.getAttribute("href")])).toEqual([
      ["KL Sentral", "/station/1"],
      ["Abdullah Hukum", "/station/65"],
    ]);
    expect(badges.every((badge) => badge.tagName === "A")).toBe(true);
    expect(badges.every((badge) => badge.getAttribute("data-slot") === "badge")).toBe(true);
    expect(badges[0]?.classList.contains("border-border")).toBe(true);
  });
});

// An incident's naive start and end are Kuala Lumpur wall time and "now" is a real instant. Parsed
// in the process zone, the live "Ongoing for" timer was off by that zone's distance from +08:00
// (7 h too long on UTC for a start an hour ago), and "Lasted" by an hour when the rider's own zone
// changed its clock between the two times: New York is the zone that does.
const CARD_ZONES = [...SPEC_ZONES, "America/New_York"] as const;
const OFFSET_MINUTES: Record<(typeof CARD_ZONES)[number], number> = {
  UTC: 0,
  "Asia/Kuala_Lumpur": -480,
  "America/New_York": 240,
};

describe.each(CARD_ZONES)("IncidentCardComponent times in %s", (tz) => {
  let fixture: ComponentFixture<IncidentCardComponent>;

  beforeEach(async () => {
    vi.stubEnv("TZ", tz);
    vi.useFakeTimers({ toFake: ["Date"] });
    await TestBed.configureTestingModule({
      imports: [IncidentCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AuthService,
          useValue: { user: signal(null), isLoggedIn: signal(false), isAdmin: signal(false) },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn().mockResolvedValue({}) } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(IncidentCardComponent);
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  /** The text of the first element that starts with `prefix` ("Lasted", "Ongoing for"). */
  function lineStartingWith(prefix: string): string | undefined {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("div, span"))
      .map((element) => element.textContent?.trim() ?? "")
      .find((text) => text.startsWith(prefix));
  }

  /** Renders an unresolved incident and lets the live timer take its first reading. */
  async function renderOngoing(startDatetime: string): Promise<void> {
    fixture.componentRef.setInput("incident", makeIncident({ startDatetime, endDatetime: null }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(OFFSET_MINUTES[tz]);
  });

  it("counts 'Ongoing for' from the Kuala Lumpur start", async () => {
    // 10:00 MYT on the 24th is 02:00 UTC: read in UTC the 09:00 start is 7 h in the future.
    vi.setSystemTime(mytInstant("2026-10-24", "10:00:00"));

    await renderOngoing(naiveMyt("2026-10-24", "09:00:00"));

    expect(lineStartingWith("Ongoing for")).toBe("Ongoing for 1 hour");
  });

  it("counts 'Ongoing for' from a start that carries its own zone", async () => {
    vi.setSystemTime(mytInstant("2026-10-24", "10:00:00"));

    await renderOngoing("2026-10-24T01:00:00Z");

    expect(lineStartingWith("Ongoing for")).toBe("Ongoing for 1 hour");
  });

  it("measures 'Lasted' in Kuala Lumpur time, which has no DST", () => {
    // 14 days in Kuala Lumpur; 14 days and an hour on a New York clock, which fell back on 1 Nov.
    fixture.componentRef.setInput(
      "incident",
      makeIncident({
        startDatetime: naiveMyt("2026-10-20", "10:00:00"),
        endDatetime: naiveMyt("2026-11-03", "10:00:00"),
      }),
    );
    fixture.detectChanges();

    expect(lineStartingWith("Lasted")).toBe("Lasted 14 days");
  });
});
