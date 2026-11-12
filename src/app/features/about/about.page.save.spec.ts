import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { environment } from "../../../environments/environment";
import { PublicAboutDocument } from "./data/about.model";
import { SAVE_ABOUT_DOC } from "./about.page";

// The unit-test builder shares one module cache across spec files (`isolate: false`), so reset it on
// both sides of this file (a later real `AuthService` would otherwise be built on the stubbed
// `firebase/app`); see "Unit-test isolation" in docs/COMPONENTS.md.
vi.hoisted(() => vi.resetModules());

// `vi.mock` factories are hoisted above imports, so shared handles come from `vi.hoisted`.
const firebase = vi.hoisted(() => ({
  getApps: vi.fn(),
  initializeApp: vi.fn(),
  getFirestore: vi.fn(),
  setDoc: vi.fn(),
}));

vi.mock("firebase/app", () => ({
  getApps: firebase.getApps,
  initializeApp: firebase.initializeApp,
}));

vi.mock("firebase/firestore", () => ({
  getFirestore: firebase.getFirestore,
  doc: (...path: unknown[]) => ({ path }),
  setDoc: firebase.setDoc,
}));

afterAll(() => vi.resetModules());

const DOC: PublicAboutDocument = {
  aboutProject: "We build transit tools.",
  personnel: [],
  techStacks: [],
  communityProjects: [],
  projects: [],
};

/** The one write to `public/about`, the only code that loads the Firestore SDK on these pages. */
describe("SAVE_ABOUT_DOC", () => {
  const app = { name: "[DEFAULT]" };
  const db = { type: "firestore" };

  beforeEach(() => {
    firebase.getApps.mockReset().mockReturnValue([app]);
    firebase.initializeApp.mockReset().mockReturnValue(app);
    firebase.getFirestore.mockReset().mockReturnValue(db);
    firebase.setDoc.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  it("writes the document to public/about on the app that already exists", async () => {
    await TestBed.inject(SAVE_ABOUT_DOC)(DOC);

    expect(firebase.initializeApp).not.toHaveBeenCalled();
    expect(firebase.getFirestore).toHaveBeenCalledWith(app);
    expect(firebase.setDoc).toHaveBeenCalledTimes(1);
    expect(firebase.setDoc).toHaveBeenCalledWith({ path: [db, "public", "about"] }, DOC);
  });

  it("starts the Firebase app first when none exists yet", async () => {
    firebase.getApps.mockReturnValue([]);

    await TestBed.inject(SAVE_ABOUT_DOC)(DOC);

    expect(firebase.initializeApp).toHaveBeenCalledWith(environment.firebase);
    expect(firebase.getFirestore).toHaveBeenCalledWith(app);
    expect(firebase.setDoc).toHaveBeenCalledTimes(1);
  });

  it("lets a refused write reach the caller, which toasts it", async () => {
    firebase.setDoc.mockRejectedValue(new Error("Missing or insufficient permissions."));

    await expect(TestBed.inject(SAVE_ABOUT_DOC)(DOC)).rejects.toThrow(
      "Missing or insufficient permissions.",
    );
  });
});
