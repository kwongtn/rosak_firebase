/**
 * A test bed for the station equipment section and its report sheet: the real services and
 * components, an HTTP backend the spec answers by operation name, and a stub `AuthService` whose
 * session and sign-in the spec controls. The auth interceptor is in, and signs nothing until a spec
 * sets `AUTH_SESSION`. Nothing leaves the process.
 */

import { provideHttpClient, withInterceptors } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from "@angular/common/http/testing";
import {
  CUSTOM_ELEMENTS_SCHEMA,
  PLATFORM_ID,
  RESPONSE_INIT,
  provideZonelessChangeDetection,
  signal,
} from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { vi } from "vitest";

import { AuthService } from "../app/core/auth/auth.service";
import { authInterceptor } from "../app/core/http/auth.interceptor";
import type { FaultStation } from "../app/features/station-faults/data/fault-actions.service";
import type {
  AssetReportResult,
  FaultClass,
  FaultRules,
  StationBoardQueryData,
  TimelineIssue,
  UnitBoardQueryData,
  UnitPageQueryData,
  UnitPageStatus,
  UnitStatus,
} from "../app/features/station-faults/data/fault.queries";
import { StationEquipmentComponent } from "../app/features/station-faults/station-equipment/station-equipment.component";
import { UnitPage } from "../app/features/station-faults/unit-page/unit-page.component";
import { NotFoundPage } from "../app/features/not-found/not-found.page";
import { AppFooterComponent } from "../app/shell/app-footer/app-footer.component";
import { AppNavComponent } from "../app/shell/app-nav/app-nav.component";

export const STATION: FaultStation = {
  id: "7",
  displayName: "Pasar Seni",
  lines: [
    { id: "4", code: "LRT KJL", displayName: "LRT Kelana Jaya Line" },
    { id: "9", code: "MRT KGL", displayName: "MRT Kajang Line" },
  ],
};

export const RULES: FaultRules = {
  enabled: true,
  ridersToClose: 2,
  quietCloseHours: 72,
  nudgeDaysReported: 3,
  nudgeDaysConfirmed: 7,
  undoMinutes: 15,
  minAccountAgeDays: 1,
  noteMaxLength: 280,
  notesEnabled: false,
};

export const CLASSES: FaultClass[] = [
  { code: "LIFT", label: "Lift", problems: [{ code: "NOT_WORKING", label: "Not working" }] },
  {
    code: "ESCALATOR",
    label: "Escalator",
    problems: [
      { code: "STOPPED", label: "Stopped, can be walked" },
      { code: "CLOSED_OFF", label: "Closed off" },
    ],
  },
];

export function board(
  units: UnitStatus[],
  over: Partial<Omit<StationBoardQueryData, "unitBoard">> = {},
): StationBoardQueryData {
  return {
    assetRules: RULES,
    assetClasses: CLASSES,
    canModerateAssets: false,
    unitBoard: units,
    ...over,
  };
}

export function result(over: Partial<AssetReportResult> = {}): AssetReportResult {
  return {
    outcome: "RECORDED",
    error: null,
    joinedExisting: false,
    entryId: "r:11111111-1111-4111-8111-111111111111",
    assetId: "a1",
    similarAssetIds: [],
    ...over,
  };
}

export interface FakeAuth {
  isLoggedIn: ReturnType<typeof signal<boolean>>;
  user: ReturnType<typeof signal<{ uid: string } | null>>;
  whenReady: Promise<void>;
  login: ReturnType<typeof vi.fn>;
}

export function fakeAuth(signedIn = true): FakeAuth {
  return {
    isLoggedIn: signal(signedIn),
    user: signal(signedIn ? { uid: "u1" } : null),
    whenReady: Promise.resolve(),
    login: vi.fn(),
  };
}

export interface Harness {
  fixture: ComponentFixture<StationEquipmentComponent>;
  http: HttpTestingController;
  auth: FakeAuth;
  root: () => HTMLElement;
  byTestId: (id: string) => HTMLElement | null;
  allByTestId: (id: string) => HTMLElement[];
  /** The one pending request for an operation (`StationBoard`, `ReportAssetProblem`, …). */
  expectOp: (name: string) => TestRequest;
  /** Lets answers land and the view settle. */
  settle: () => Promise<void>;
  click: (el: HTMLElement | null | undefined) => Promise<void>;
}

/** Matches a GraphQL request of the operation `name`. */
function isOp(name: string) {
  return (r: { method: string; body: unknown }): boolean =>
    r.method === "POST" &&
    typeof (r.body as { query?: unknown })?.query === "string" &&
    new RegExp(`(query|mutation) ${name}\\b`).test((r.body as { query: string }).query);
}

export function createEquipment(
  options: { auth?: FakeAuth; platform?: "browser" | "server"; station?: FaultStation } = {},
): Harness {
  const auth = options.auth ?? fakeAuth();
  TestBed.configureTestingModule({
    imports: [StationEquipmentComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: PLATFORM_ID, useValue: options.platform ?? "browser" },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(StationEquipmentComponent);
  fixture.componentRef.setInput("station", options.station ?? STATION);
  fixture.detectChanges();
  const root = (): HTMLElement => document.body;
  // Not `whenStable()`: an unanswered request is a pending task, and the specs look at the screen
  // while a send is still out.
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      TestBed.tick();
    }
    fixture.detectChanges();
  };
  return {
    fixture,
    http,
    auth,
    root,
    byTestId: (id) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`),
    allByTestId: (id) => [...root().querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)],
    expectOp: (name) => http.expectOne(isOp(name), name),
    settle,
    click: async (el) => {
      if (!el) throw new Error("nothing to click");
      el.click();
      await settle();
    },
  };
}

/** A node's text with runs of whitespace folded to one space. */
export function textOf(node: Element | null | undefined): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The unit page's server-rendered answer: Pasar Seni and its lift `42`, unless overridden. */
export function unitPageData(over: Partial<UnitPageQueryData> = {}): UnitPageQueryData {
  return {
    stations: [{ id: STATION.id, displayName: STATION.displayName, lines: [...STATION.lines] }],
    assets: [
      {
        id: "42",
        assetType: "LIFT",
        shortDescription: "KJ: Ticket level to platform 2",
        longDescription: "Left lift as you face the doors",
        officialid: null,
        lineId: "4",
        insideGates: true,
        source: "TEAM",
      },
    ],
    ...over,
  };
}

/** The unit page's browser read: `units` (one, or none when gone) and the unit's listed issues. */
export function unitBoardData(
  units: UnitPageStatus[],
  history: TimelineIssue[] = [],
  over: Partial<Omit<UnitBoardQueryData, "unitBoard" | "assetIssues">> & {
    hasNextPage?: boolean;
  } = {},
): UnitBoardQueryData {
  const { hasNextPage = false, ...rest } = over;
  return {
    ...board(units, rest),
    unitBoard: units,
    assetIssues: issuePage(history, hasNextPage),
  };
}

/** A page of a unit's issues; its cursor names the last one (`after-<id>`). */
export function issuePage(
  issues: TimelineIssue[],
  hasNextPage = false,
): UnitBoardQueryData["assetIssues"] {
  const last = issues.at(-1);
  return {
    edges: issues.map((node) => ({ node })),
    pageInfo: { hasNextPage, endCursor: last ? `after-${last.id}` : null },
  };
}

export interface UnitPageHarness extends Omit<Harness, "fixture"> {
  fixture: ComponentFixture<UnitPage>;
}

/**
 * The unit page with its real children, except the nav, the footer and the 404 page (which reach
 * outside the app). `responseInit` stands in for the server's response, as on the server. `flag` is
 * what the page's read of `ASSET_FAULTS` answers (on unless said), or `"unanswered"` to leave it
 * pending.
 */
export async function createUnitPage(
  options: {
    auth?: FakeAuth;
    platform?: "browser" | "server";
    stationId?: string;
    assetId?: string;
    responseInit?: ResponseInit;
    flag?: boolean | "unanswered";
  } = {},
): Promise<UnitPageHarness> {
  const auth = options.auth ?? fakeAuth();
  // Overriding a component that owns a `@defer` block (the report sheet) needs compileComponents.
  await TestBed.configureTestingModule({
    imports: [UnitPage],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: PLATFORM_ID, useValue: options.platform ?? "browser" },
      ...(options.responseInit ? [{ provide: RESPONSE_INIT, useValue: options.responseInit }] : []),
    ],
  })
    .overrideComponent(UnitPage, {
      remove: { imports: [AppNavComponent, AppFooterComponent, NotFoundPage] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    })
    .compileComponents();
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(UnitPage);
  fixture.componentRef.setInput("id", options.stationId ?? STATION.id);
  fixture.componentRef.setInput("assetId", options.assetId ?? "42");
  fixture.detectChanges();
  TestBed.tick();
  if (options.flag !== "unanswered") {
    const flag = { data: { assetRules: { enabled: options.flag ?? true } } };
    http.match(isOp("AssetFlag")).forEach((request) => request.flush(flag));
  }
  const root = (): HTMLElement => document.body;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      TestBed.tick();
    }
    fixture.detectChanges();
  };
  return {
    fixture,
    http,
    auth,
    root,
    byTestId: (id) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`),
    allByTestId: (id) => [...root().querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)],
    expectOp: (name) => http.expectOne(isOp(name), name),
    settle,
    click: async (el) => {
      if (!el) throw new Error("nothing to click");
      el.click();
      await settle();
    },
  };
}
