import {
  Component,
  WritableSignal,
  output,
  provideZonelessChangeDetection,
  signal,
} from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../core/auth/auth.service";
import { ImageUploadService } from "../../core/upload/image-upload.service";
import { ToastService } from "../../ui/toast/toast.service";
import { AccountPanelComponent } from "../account-panel/account-panel.component";
import { NAV_LINKS } from "../nav-config";
import { AppNavIconTrayComponent } from "./app-nav-icon-tray.component";
import { GENERIC_TITLE } from "./app-nav.util";
import { AppNavComponent } from "./app-nav.component";
import { LOAD_TRACKER } from "./tracker-preload.service";

@Component({ template: "" })
class TestPage {}

// The account sheet's panel and the icon tray pull in half the app (GraphQL, Firebase, theme,
// Sentry feedback) and have specs of their own; the nav's links and preload wiring need neither.
@Component({ selector: "app-account-panel", template: "" })
class StubAccountPanel {
  readonly loggedOut = output<void>();
}

@Component({ selector: "div[app-nav-icon-tray]", template: "" })
class StubIconTray {
  readonly accountRequested = output<void>();
}

interface RenderOptions {
  url?: string;
  admin?: boolean;
  /** `(hover: hover) and (pointer: fine)`: a popover instead of the touch sheet. */
  hoverCapable?: boolean;
}

describe("AppNavComponent", () => {
  const load = vi.fn<() => Promise<unknown>>();
  let uploads: { pendingCount: WritableSignal<number>; heldOrRefusedCount: WritableSignal<number> };
  let toast: { success: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    load.mockReset();
    load.mockResolvedValue({});
    uploads = { pendingCount: signal(0), heldOrRefusedCount: signal(0) };
    toast = { success: vi.fn() };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function renderNav(
    options: RenderOptions = {},
  ): Promise<ComponentFixture<AppNavComponent>> {
    const { url = "/gallery", admin = false, hoverCapable = false } = options;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: hoverCapable,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      // The sheet's CDK focus trap listens through the legacy pair.
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }));
    await TestBed.resetTestingModule()
      .configureTestingModule({
        imports: [AppNavComponent],
        providers: [
          provideZonelessChangeDetection(),
          provideRouter([{ path: "**", component: TestPage }]),
          // Stubs, not the real services: see compact-nav.component.spec.ts on the shared registry.
          { provide: AuthService, useValue: { isLoggedIn: signal(admin), isAdmin: signal(admin) } },
          { provide: ImageUploadService, useValue: uploads },
          { provide: ToastService, useValue: toast },
          { provide: LOAD_TRACKER, useValue: load },
        ],
      })
      .overrideComponent(AppNavComponent, {
        remove: { imports: [AccountPanelComponent, AppNavIconTrayComponent] },
        add: { imports: [StubAccountPanel, StubIconTray] },
      })
      .compileComponents();

    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(AppNavComponent);
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<AppNavComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Every anchor to `href` in the bar: the inline row's, then (once open) the collapsed menu's. */
  function anchorsTo(
    fixture: ComponentFixture<AppNavComponent>,
    href: string,
  ): HTMLAnchorElement[] {
    const root = fixture.nativeElement as HTMLElement;
    return [...root.querySelectorAll<HTMLAnchorElement>(`a[href="${href}"]`)];
  }

  function trigger(fixture: ComponentFixture<AppNavComponent>): HTMLButtonElement {
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    );
    if (!button) {
      throw new Error("The collapsed menu trigger is not in the bar");
    }
    return button;
  }

  // jsdom evaluates no container query, so what CSS then shows is checked in e2e/app-nav.spec.ts;
  // the server HTML is checked in app-nav.server.spec.ts. These specs pin the markup it works on.
  describe("both link variants, for CSS to choose", () => {
    it("renders every module link and the collapsed trigger in the first render", async () => {
      const fixture = await renderNav();
      const root = fixture.nativeElement as HTMLElement;

      const [firstTracker] = anchorsTo(fixture, "/tracker");
      const inlineRow = firstTracker.parentElement as HTMLElement;
      const inlineHrefs = [...inlineRow.querySelectorAll("a")].map((a) => a.getAttribute("href"));
      expect(inlineHrefs).toEqual(NAV_LINKS.map((link) => link.path));
      expect(trigger(fixture).textContent).toContain("Gallery");

      // Neither variant waits for a measurement or a `matchMedia`: they are all in the first render.
      expect(root.querySelectorAll("button[aria-expanded]")).toHaveLength(1);
    });

    it("puts the 64rem and 80rem container breakpoints on the row, the trigger and the wordmark", async () => {
      const fixture = await renderNav();
      const root = fixture.nativeElement as HTMLElement;

      const inlineRow = anchorsTo(fixture, "/tracker")[0].parentElement as HTMLElement;
      expect([...inlineRow.classList]).toEqual(expect.arrayContaining(["hidden", "@5xl/nav:flex"]));
      expect(trigger(fixture).classList.contains("@5xl/nav:hidden")).toBe(true);

      const wordmark = [...root.querySelectorAll("span")].find(
        (span) => span.textContent?.trim() === GENERIC_TITLE,
      );
      expect([...(wordmark?.classList ?? [])]).toEqual(
        expect.arrayContaining(["hidden", "@7xl/nav:inline"]),
      );
    });

    it("puts the 64rem breakpoint on the opened popover too, as on the trigger", async () => {
      const fixture = await renderNav({ hoverCapable: true });

      trigger(fixture).click();
      await settle(fixture);
      const [, menuTracker] = anchorsTo(fixture, "/tracker");

      expect(menuTracker.parentElement?.classList.contains("@5xl/nav:hidden")).toBe(true);
    });

    it("labels the collapsed trigger with the current module", async () => {
      const fixture = await renderNav({ url: "/insiden" });

      expect(trigger(fixture).textContent).toContain("Insiden");
    });

    it("names the logo link itself, since its wordmark is hidden below 80rem", async () => {
      const fixture = await renderNav();

      const [logo] = anchorsTo(fixture, "/spotting");
      expect(logo.getAttribute("aria-label")).toBe(GENERIC_TITLE);
    });

    it("adds Profile and Console to the inline row for an admin", async () => {
      const fixture = await renderNav({ admin: true });
      const root = fixture.nativeElement as HTMLElement;

      const inlineRow = anchorsTo(fixture, "/tracker")[0].parentElement as HTMLElement;
      expect(inlineRow.querySelector('a[href="/profile"]')).not.toBeNull();
      expect(inlineRow.querySelector("div[app-console-menu]")).not.toBeNull();
      expect(root.querySelectorAll("div[app-console-menu]")).toHaveLength(1);
    });
  });

  describe("measuring", () => {
    it("uses no ResizeObserver and no resize listener", async () => {
      const observed = vi.fn();
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor() {
            observed();
          }
          observe(): void {}
          unobserve(): void {}
          disconnect(): void {}
        },
      );
      const listen = vi.spyOn(window, "addEventListener");
      let types: string[];
      try {
        await renderNav();
        types = listen.mock.calls.map(([type]) => type);
      } finally {
        listen.mockRestore();
      }
      // The scroll listener is registered in the same `afterNextRender`, so it proves that ran.
      expect(types).toContain("scroll");
      expect(types).not.toContain("resize");
      expect(observed).not.toHaveBeenCalled();
    });
  });

  describe("when the photo uploads finish", () => {
    /** Runs one upload run in the stub: photos queued, then the queue empties. */
    async function finishRun(
      fixture: ComponentFixture<AppNavComponent>,
      heldOrRefused: number,
    ): Promise<void> {
      uploads.pendingCount.set(2);
      await settle(fixture);
      // Raised before the queue drops to zero, as the service does.
      uploads.heldOrRefusedCount.set(heldOrRefused);
      uploads.pendingCount.set(0);
      await settle(fixture);
    }

    it("says every photo is uploaded after a run that sent them all", async () => {
      const fixture = await renderNav();

      await finishRun(fixture, 0);

      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "Uploads complete",
        "All your photos have been uploaded — you can close this tab now.",
      );
    });

    it("does not say so after a run that held a photo for review or refused one", async () => {
      const fixture = await renderNav();

      await finishRun(fixture, 1);

      expect(toast.success).not.toHaveBeenCalled();
    });
  });

  describe("starting the tracker download", () => {
    it.each(["pointerenter", "focus"])(
      "does so once on %s over the inline Tracker link and not for another link",
      async (type) => {
        const fixture = await renderNav();

        anchorsTo(fixture, "/gallery")[0].dispatchEvent(new Event(type));
        anchorsTo(fixture, "/about")[0].dispatchEvent(new Event(type));
        expect(load).not.toHaveBeenCalled();

        const [tracker] = anchorsTo(fixture, "/tracker");
        tracker.dispatchEvent(new Event(type));
        tracker.dispatchEvent(new Event(type));

        expect(load).toHaveBeenCalledOnce();
      },
    );

    it.each([
      ["a hover-capable device's popover", true],
      ["a touch device's sheet", false],
    ])(
      "does so from the collapsed menu's Tracker entry too, on %s",
      async (_name, hoverCapable) => {
        const fixture = await renderNav({ hoverCapable });

        trigger(fixture).click();
        await settle(fixture);
        const [, menuTracker] = anchorsTo(fixture, "/tracker");
        expect(menuTracker).toBeDefined();
        menuTracker.dispatchEvent(new Event("pointerenter"));

        expect(load).toHaveBeenCalledOnce();
      },
    );
  });
});
