import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import {
  CUSTOM_ELEMENTS_SCHEMA,
  WritableSignal,
  provideZonelessChangeDetection,
  signal,
} from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { flushPublicDoc } from "../../../testing/firestore-rest";
import { AuthService } from "../../core/auth/auth.service";
import { ToastService } from "../../ui/toast/toast.service";
import { AdSlotComponent } from "../../ui/ad-slot/ad-slot.component";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { PublicAboutDocument } from "./data/about.model";
import { AboutPage, SAVE_ABOUT_DOC } from "./about.page";

const FULL_DOC: PublicAboutDocument = {
  aboutProject: "We build transit tools.",
  projects: [
    {
      name: "Alpha Tracker",
      description: "Live bus map",
      startDate: "2024-01",
      display: true,
      status: "beta",
    },
    {
      name: "Beta Atlas",
      description: "Route atlas",
      startDate: "2023-05",
      display: true,
      status: "stable",
    },
    {
      name: "Hidden Thing",
      description: "Not public",
      startDate: "2022-01",
      display: false,
      status: "alpha",
    },
  ],
  personnel: [
    {
      name: "Ann Lee",
      avatar: "",
      title: "Engineer",
      description: "Builds things",
      display: true,
      retired: false,
      startDate: "2020-01",
      endDate: "",
      order: 1,
      socials: [],
    },
  ],
  techStacks: [
    {
      name: "Angular",
      description: "Frontend framework",
      iconUrl: "",
      url: "https://angular.dev",
    },
  ],
  communityProjects: [
    {
      name: "Community Map",
      description: "Shared map",
      iconUrl: "",
      url: "https://example.com/map",
    },
  ],
};

/** A legacy doc: rows with no `display` field at all, as hand-edited Firestore data can contain. */
const LEGACY_DOC = {
  aboutProject: "Legacy text",
  projects: [{ name: "Legacy Project", description: "old", startDate: "2021-01", status: "beta" }],
  personnel: [{ name: "Legacy Person", title: "Old", startDate: "2019-01", order: 1 }],
  techStacks: [],
  communityProjects: [],
} as unknown as PublicAboutDocument;

describe("AboutPage", () => {
  let fixture: ComponentFixture<AboutPage>;
  let root: HTMLElement;
  let httpMock: HttpTestingController;
  let auth: { isAdmin: WritableSignal<boolean> };
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let save: ReturnType<typeof vi.fn>;

  function detect(): void {
    fixture.detectChanges();
  }

  /** Answers the page's read of `public/about` (`undefined` = no such document, a 404). */
  async function answer(doc: PublicAboutDocument | undefined, errorStatus?: number): Promise<void> {
    flushPublicDoc(httpMock, "about", doc, errorStatus);
    await fixture.whenStable();
    detect();
  }

  function buttonWithText(text: string): HTMLButtonElement {
    const match = [...root.querySelectorAll("button")].find(
      (b) => (b.textContent ?? "").replace(/\s+/g, " ").trim() === text,
    );
    if (!match) throw new Error(`button "${text}" not rendered`);
    return match;
  }

  function searchInput(): HTMLInputElement {
    const input = root.querySelector<HTMLInputElement>('input[type="search"]');
    if (!input) throw new Error("search input not rendered");
    return input;
  }

  /** Clicks Edit and waits for the `@defer`-loaded editor to render. */
  async function openEditor(): Promise<void> {
    buttonWithText("Edit").click();
    detect();
    await fixture.whenStable();
    detect();
  }

  function typeSearch(term: string): void {
    const input = searchInput();
    input.value = term;
    input.dispatchEvent(new Event("input"));
    detect();
  }

  function createPage(): void {
    fixture = TestBed.createComponent(AboutPage);
    root = fixture.nativeElement as HTMLElement;
    detect();
  }

  beforeEach(async () => {
    auth = { isAdmin: signal(false) };
    toast = { success: vi.fn(), error: vi.fn() };
    save = vi.fn().mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [AboutPage],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: ToastService, useValue: toast },
        { provide: SAVE_ABOUT_DOC, useValue: save },
      ],
    })
      // Shell and ad children pull in live services; the page's own markup is what's under test.
      .overrideComponent(AboutPage, {
        remove: { imports: [AdSlotComponent, AppNavComponent, AppFooterComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // One read per visit: no live listener, no read-back after a save, nothing left unanswered.
    httpMock.verify();
    fixture?.destroy();
  });

  it("holds at least a screen of the page's own layout while the document loads", async () => {
    createPage();

    // jsdom has no layout: pin the class that keeps the footer below the fold until the swap.
    expect(root.querySelector("main")?.classList).toContain("min-h-screen");
    const loading = root.querySelector('[data-testid="about-loading"]');
    expect(loading?.getAttribute("aria-busy")).toBe("true");
    const cardGrid = loading?.querySelector(".grid");
    expect(cardGrid?.className).toContain("sm:grid-cols-2 lg:grid-cols-3");
    expect(cardGrid?.querySelectorAll("[hlmSkeleton]")).toHaveLength(3);

    await answer(FULL_DOC);

    expect(root.querySelector('[data-testid="about-loading"]')).toBeNull();
  });

  it("renders one h1 and a heading, id and jump link for each visible section", async () => {
    createPage();
    await answer(FULL_DOC);

    expect(root.querySelectorAll("h1")).toHaveLength(1);

    const headingIds: Record<string, string> = {
      "About the team": "team",
      "Tech Stack & Open Source": "tech-stack",
      "Other Community Projects": "community",
      Projects: "projects",
    };
    for (const [text, id] of Object.entries(headingIds)) {
      const heading = [...root.querySelectorAll("h2")].find(
        (h) => (h.textContent ?? "").trim() === text,
      );
      expect(heading, text).toBeDefined();
      expect(heading?.id, text).toBe(id);
    }

    expect(searchInput().getAttribute("aria-label")).toBeTruthy();

    const nav = root.querySelector('nav[aria-label="On this page"]');
    expect(nav).not.toBeNull();
    const jumpLabels = [...(nav?.querySelectorAll("button") ?? [])].map((b) =>
      (b.textContent ?? "").trim(),
    );
    expect(jumpLabels).toEqual(["Projects", "Team", "Tech stack", "Community"]);
  });

  it("shows the empty state and no search input when the doc is missing", async () => {
    createPage();
    await answer(undefined);

    expect(root.querySelector('[data-testid="about-empty"]')).not.toBeNull();
    expect(root.querySelector('input[type="search"]')).toBeNull();
  });

  it("shows a no-results message for an unmatched search and Clear restores the sections", async () => {
    createPage();
    await answer(FULL_DOC);

    typeSearch("zzz-no-match");

    const message = root.querySelector('[data-testid="about-no-results"]');
    expect(message?.textContent).toContain("zzz-no-match");
    expect(root.querySelector("h2#projects")).toBeNull();

    buttonWithText("Clear").click();
    detect();

    expect(root.querySelector('[data-testid="about-no-results"]')).toBeNull();
    expect(searchInput().value).toBe("");
    expect(root.querySelector("h2#projects")).not.toBeNull();
    expect(root.querySelector("h2#team")).not.toBeNull();
  });

  it("shows an alert with Retry when the read fails, and Retry reads again", async () => {
    createPage();
    await answer(undefined, 503);

    expect(root.querySelector('[role="alert"]')).not.toBeNull();

    buttonWithText("Retry").click();
    detect();

    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();

    await answer(FULL_DOC);

    expect(root.querySelector("h2#projects")).not.toBeNull();
  });

  it("disables Save while the write is pending, ignores a second click, and closes on success", async () => {
    auth.isAdmin.set(true);
    createPage();
    await answer(FULL_DOC);

    await openEditor();

    let resolveSave: () => void = () => undefined;
    save.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveSave = resolve;
      }),
    );

    const saveButton = buttonWithText("Save");
    saveButton.click();
    detect();

    expect(saveButton.disabled).toBe(true);
    expect(saveButton.textContent?.trim()).toBe("Saving…");

    saveButton.click();
    detect();
    expect(save).toHaveBeenCalledTimes(1);

    resolveSave();
    await fixture.whenStable();
    detect();

    expect(save).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(root.querySelector('select[aria-label="Status"]')).toBeNull();
    expect(buttonWithText("Edit")).toBeDefined();
  });

  it("toasts a refused write and keeps the editor open with the draft, showing the old document", async () => {
    auth.isAdmin.set(true);
    createPage();
    await answer(FULL_DOC);
    await openEditor();

    const intro = root.querySelector<HTMLTextAreaElement>("#about-project-input");
    if (!intro) throw new Error("intro textarea not rendered");
    intro.value = "Unsaved words.";
    intro.dispatchEvent(new Event("input"));
    save.mockRejectedValueOnce(new Error("Missing or insufficient permissions."));
    buttonWithText("Save").click();
    await fixture.whenStable();
    detect();

    expect(toast.error).toHaveBeenCalledWith("Save failed", "Missing or insufficient permissions.");
    expect(toast.success).not.toHaveBeenCalled();
    // The editor stays, with the draft intact and Save usable again; the page still shows the
    // document that was read, and nothing reads it again (afterEach's verify() fails on a read).
    expect(root.querySelector<HTMLTextAreaElement>("#about-project-input")?.value).toBe(
      "Unsaved words.",
    );
    expect(buttonWithText("Save").disabled).toBe(false);
    expect(root.querySelector("p.max-w-prose")?.textContent).toContain("We build transit tools.");
  });

  it("shows the saved document at once, without reading it back", async () => {
    auth.isAdmin.set(true);
    createPage();
    await answer(FULL_DOC);
    await openEditor();

    const intro = root.querySelector<HTMLTextAreaElement>("#about-project-input");
    if (!intro) throw new Error("intro textarea not rendered");
    intro.value = "We build better transit tools.";
    intro.dispatchEvent(new Event("input"));
    buttonWithText("Save").click();
    await fixture.whenStable();
    detect();

    expect(root.querySelector("#about-project-input")).toBeNull();
    expect(root.textContent).toContain("We build better transit tools.");
    // afterEach's verify() fails on a second read of `public/about`.
  });

  it("keeps a legacy row without `display` hidden on the public page and after saving", async () => {
    auth.isAdmin.set(true);
    createPage();
    await answer(LEGACY_DOC);

    expect(root.querySelector("h2#projects")).toBeNull();
    expect(root.querySelector("h2#team")).toBeNull();
    expect(root.textContent).not.toContain("Legacy Project");
    expect(root.textContent).not.toContain("Legacy Person");

    await openEditor();
    buttonWithText("Save").click();
    await fixture.whenStable();
    detect();

    expect(save).toHaveBeenCalledTimes(1);
    const payload = save.mock.calls[0][0] as {
      projects: Array<{ name: string; display: boolean }>;
      personnel: Array<{ name: string; display: boolean }>;
    };
    expect(payload.projects.find((p) => p.name === "Legacy Project")?.display).toBe(false);
    expect(payload.personnel.find((p) => p.name === "Legacy Person")?.display).toBe(false);
  });

  it("steps section headings down from the page title and keeps the intro to a readable measure", async () => {
    createPage();
    await answer(FULL_DOC);

    expect(root.querySelector("h1")?.classList.contains("text-2xl")).toBe(true);
    for (const id of ["projects", "team", "tech-stack", "community"]) {
      const heading = root.querySelector(`h2#${id}`);
      expect(heading?.classList.contains("text-lg"), id).toBe(true);
      expect(heading?.classList.contains("text-2xl"), id).toBe(false);
    }
    const intro = [...root.querySelectorAll("p")].find((p) =>
      (p.textContent ?? "").includes("We build transit tools."),
    );
    expect(intro?.classList.contains("max-w-prose")).toBe(true);
  });

  it("shows when a live project started, and nothing for a planned one", async () => {
    createPage();
    await answer({
      ...FULL_DOC,
      projects: [
        ...FULL_DOC.projects,
        {
          name: "Future Thing",
          description: "Someday",
          startDate: "2027-01",
          display: true,
          status: "planned",
        },
      ],
    });

    const text = root.textContent ?? "";
    expect(text).toContain("Started Jan 2024");
    expect(text).toContain("Started May 2023");
    expect(text).not.toContain("Started Jan 2027");
    expect(text).not.toContain("Started Jan 2022"); // the hidden project
  });

  it("falls back to initials for a person without an avatar", async () => {
    createPage();
    await answer(FULL_DOC);

    expect(root.querySelector('[data-testid="avatar-initials"]')?.textContent?.trim()).toBe("AL");
    expect(root.querySelector("app-avatar img")).toBeNull();
  });

  it("swaps a tech or community icon that fails to load for the name's initials", async () => {
    createPage();
    await answer({
      ...FULL_DOC,
      techStacks: [{ ...FULL_DOC.techStacks[0], iconUrl: "https://dead.example/angular.png" }],
      communityProjects: [{ ...FULL_DOC.communityProjects[0], iconUrl: "/about-icons/map.webp" }],
    });

    const icons = [...root.querySelectorAll<HTMLImageElement>("img.size-8")];
    expect(icons.map((img) => img.getAttribute("src"))).toEqual([
      "https://dead.example/angular.png",
      "/about-icons/map.webp",
    ]);
    for (const img of icons) {
      expect(img.getAttribute("width")).toBe("32");
      expect(img.getAttribute("height")).toBe("32");
    }

    icons[0].dispatchEvent(new Event("error"));
    detect();

    expect(root.querySelector('img[src="https://dead.example/angular.png"]')).toBeNull();
    const fallback = root.querySelector('[data-testid="icon-fallback"]');
    expect(fallback?.textContent?.trim()).toBe("A");
    expect(fallback?.getAttribute("aria-hidden")).toBe("true");
    expect(root.querySelector('img[src="/about-icons/map.webp"]')).not.toBeNull();
  });

  it("sends no referrer to any third-party image host", async () => {
    createPage();
    await answer({
      ...FULL_DOC,
      personnel: [{ ...FULL_DOC.personnel[0], avatar: "https://i.example/ann.jpg" }],
      techStacks: [{ ...FULL_DOC.techStacks[0], iconUrl: "https://cdn.example/angular.png" }],
    });

    const images = [...root.querySelectorAll("img")];
    expect(images.length).toBe(3); // donate button, avatar, tech icon
    for (const img of images) {
      expect(img.getAttribute("referrerpolicy"), img.getAttribute("src") ?? "").toBe("no-referrer");
    }
  });

  it("marks every new-tab link with the visual arrow as well as the sr-only cue", async () => {
    createPage();
    await answer({
      ...FULL_DOC,
      personnel: [
        {
          ...FULL_DOC.personnel[0],
          socials: [{ name: "GitHub", link: "https://github.com/ann", type: "github" }],
        },
      ],
    });

    const links = [
      'a[href^="https://github.com/kwongtn"]',
      'a[href="https://github.com/ann"]',
      'a[href="https://angular.dev"]',
      'a[href="https://example.com/map"]',
    ];
    for (const selector of links) {
      const link = root.querySelector(selector);
      expect(link, selector).not.toBeNull();
      expect(link?.querySelector("app-external-link-icon"), selector).not.toBeNull();
      expect(link?.textContent, selector).toContain("(opens in new tab)");
    }
  });
});
