import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { PLATFORM_ID, provideZonelessChangeDetection, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPEC_ZONES } from "../../../testing/naive-myt";
import { ANONYMOUS } from "../../core/http/auth.interceptor";
import { NewVersionService } from "../../core/version/new-version.service";
import { AppFooterComponent } from "./app-footer.component";

describe("AppFooterComponent", () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppFooterComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        // The real service polls /version.json on construction and injects ToastService;
        // the footer only reads `hasNewVersion` from it.
        { provide: NewVersionService, useValue: { hasNewVersion: signal(false) } },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  /** Renders the footer and settles its backend-version httpResource so no request outlives
   * the test. `buildTimestamp` replaces the generated build time, which is the moment of the last
   * `npm run generate`; `backendDatetime` is the commit time the backend answers with. */
  function render(
    buildTimestamp?: string,
    backendDatetime: string | null = null,
  ): ComponentFixture<AppFooterComponent> {
    const fixture = TestBed.createComponent(AppFooterComponent);
    if (buildTimestamp) {
      const footer = fixture.componentInstance as unknown as {
        buildInfo: { hash: string; timestamp: string };
      };
      footer.buildInfo = { ...footer.buildInfo, timestamp: buildTimestamp };
    }
    fixture.detectChanges();
    TestBed.tick();
    httpMock
      .match((request) => request.url.endsWith("version/"))
      .forEach((request) => request.flush({ hash: "unknown", datetime: backendDatetime }));
    fixture.detectChanges();
    return fixture;
  }

  /** The text of the footer's frontend and backend build lines, white space collapsed. */
  function buildLines(fixture: ComponentFixture<AppFooterComponent>): string[] {
    const root = fixture.nativeElement as HTMLElement;
    return [...root.querySelectorAll("p:first-child > span")].map((line) =>
      (line.textContent ?? "").replace(/\s+/g, " ").trim(),
    );
  }

  function anchorByText(root: HTMLElement, text: string): HTMLAnchorElement | undefined {
    return [...root.querySelectorAll("a")].find((anchor) => anchor.textContent?.trim() === text);
  }

  it("renders a Methodology link to /methodology in the footer's legal paragraph", () => {
    const fixture = render();
    const root = fixture.nativeElement as HTMLElement;

    const methodology = anchorByText(root, "Methodology");
    expect(methodology).toBeDefined();
    expect(methodology?.getAttribute("href")).toBe("/methodology");

    // Same paragraph as GDPR — the legal/credits line, not the build-info block.
    const gdpr = anchorByText(root, "GDPR");
    expect(gdpr).toBeDefined();
    expect(methodology?.closest("p")).toBe(gdpr?.closest("p"));
  });

  it("asks for the backend version without the viewer's token", () => {
    const fixture = TestBed.createComponent(AppFooterComponent);
    fixture.detectChanges();
    TestBed.tick();

    const call = httpMock.expectOne((request) => request.url.endsWith("version/"));
    expect(call.request.context.get(ANONYMOUS)).toBe(true);
    call.flush({ hash: "unknown", datetime: null });
  });

  it("asks for nothing while rendering on the server, so SSR does not wait on the backend", () => {
    TestBed.resetTestingModule().configureTestingModule({
      imports: [AppFooterComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: NewVersionService, useValue: { hasNewVersion: signal(false) } },
        { provide: PLATFORM_ID, useValue: "server" },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(AppFooterComponent);
    fixture.detectChanges();
    TestBed.tick();

    httpMock.expectNone(() => true);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("Frontend");
    expect(text).not.toContain("Backend");
  });

  it("leaves the backend line out, without throwing, when the browser's request fails", async () => {
    const fixture = TestBed.createComponent(AppFooterComponent);
    fixture.detectChanges();
    TestBed.tick();
    httpMock
      .expectOne((request) => request.url.endsWith("version/"))
      .flush(null, { status: 503, statusText: "Service Unavailable" });
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("Frontend");
    expect(text).not.toContain("Backend");
  });

  it("keeps the existing GDPR link intact", () => {
    const fixture = render();
    const root = fixture.nativeElement as HTMLElement;

    const gdpr = anchorByText(root, "GDPR");
    expect(gdpr).toBeDefined();
    expect(gdpr?.getAttribute("href")).toBe("/gdpr");
  });

  /**
   * Both times are instants, and the footer is rendered by the UTC server and read again by a
   * browser anywhere. Shown in the runtime zone they differ between the two (and the build time
   * lands on another day for a Malaysian rider); shown in Kuala Lumpur time they do not.
   */
  describe.each(SPEC_ZONES)("build and commit times in TZ=%s", (zone) => {
    beforeEach(() => {
      vi.stubEnv("TZ", zone);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("runs in the zone it names", () => {
      // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
      expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(zone === "UTC" ? 0 : -480);
    });

    /** The build lines once the backend's answer has reached the page. */
    async function renderedLines(
      buildTimestamp: string,
      backendDatetime: string | null,
    ): Promise<string[]> {
      const fixture = render(buildTimestamp, backendDatetime);
      await fixture.whenStable();
      fixture.detectChanges();
      return buildLines(fixture);
    }

    it("shows the build time in Kuala Lumpur, on the next day when it is past 16:00 UTC", async () => {
      const [frontend] = await renderedLines("2026-10-23T18:30:16.624Z", null);

      expect(frontend).toContain("@ Oct 24, 2026, 2:30:16 AM");
    });

    it("shows the backend's commit time in Kuala Lumpur, whatever offset it carries", async () => {
      const [, plus8] = await renderedLines(
        "2026-10-23T18:30:16.624Z",
        "Fri, 23 Oct 2026 18:30:16 +0800",
      );
      const [, utc] = await renderedLines(
        "2026-10-23T18:30:16.624Z",
        "Wed, 19 Aug 2026 00:00:00 +0000",
      );

      expect(plus8).toContain("@ Oct 23, 2026, 6:30:16 PM");
      expect(utc).toContain("@ Aug 19, 2026, 8:00:00 AM");
    });
  });
});
