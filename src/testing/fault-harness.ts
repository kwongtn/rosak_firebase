/**
 * A test bed for the station equipment section and its report sheet: the real services and
 * components, an HTTP backend the spec answers by operation name, and a stub `AuthService` whose
 * session and sign-in the spec controls. Nothing leaves the process.
 */

import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from "@angular/common/http/testing";
import { PLATFORM_ID, provideZonelessChangeDetection, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { vi } from "vitest";

import { AuthService } from "../app/core/auth/auth.service";
import type { FaultStation } from "../app/features/station-faults/data/fault-actions.service";
import type {
  AssetReportResult,
  FaultClass,
  FaultRules,
  StationBoardQueryData,
  UnitStatus,
} from "../app/features/station-faults/data/fault.queries";
import { StationEquipmentComponent } from "../app/features/station-faults/station-equipment/station-equipment.component";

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

export function createEquipment(
  options: { auth?: FakeAuth; platform?: "browser" | "server"; station?: FaultStation } = {},
): Harness {
  const auth = options.auth ?? fakeAuth();
  TestBed.configureTestingModule({
    imports: [StationEquipmentComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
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
    expectOp: (name) =>
      http.expectOne(
        (r) =>
          r.method === "POST" &&
          typeof (r.body as { query?: unknown })?.query === "string" &&
          new RegExp(`(query|mutation) ${name}\\b`).test((r.body as { query: string }).query),
        name,
      ),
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
