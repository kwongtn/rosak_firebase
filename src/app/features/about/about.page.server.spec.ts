import { HttpErrorResponse, HttpResponse } from "@angular/common/http";
import { CUSTOM_ELEMENTS_SCHEMA, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { of, throwError } from "rxjs";
import { beforeEach, describe, expect, it } from "vitest";

import { restDocument } from "../../../testing/firestore-rest";
import { renderOnServer, reparsedBody, sentBody } from "../../../testing/server-render";
import { AuthService } from "../../core/auth/auth.service";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { PublicAboutDocument } from "./data/about.model";
import { AboutPage } from "./about.page";

/**
 * The real /about template through the real server path: what a crawler or a link-preview scraper
 * receives. The jsdom `TestBed` specs show the page after the browser's first render; only this one
 * shows that the server already renders the document, the meta tags and a body the browser's parser
 * rebuilds unchanged (hydration finds a different DOM otherwise: NG0500).
 */
const DOC: PublicAboutDocument = {
  aboutProject: "We build transit tools.",
  projects: [
    {
      name: "Alpha Tracker",
      description: "Live bus map",
      startDate: "2024-01",
      display: true,
      status: "beta",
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
      socials: [{ name: "GitHub", link: "https://github.com/ann", type: "github" }],
    },
    {
      name: "Bo Tan",
      avatar: "",
      title: "Designer",
      description: "",
      display: true,
      retired: true,
      startDate: "2019-01",
      endDate: "2021-06",
      order: 2,
      socials: [],
    },
  ],
  techStacks: [
    {
      name: "Angular",
      description: "Frontend framework",
      iconUrl: "/about-icons/angular.webp",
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

const FOUND = () => of(new HttpResponse({ status: 200, body: restDocument("about", DOC) }));

describe("AboutPage (server render)", () => {
  const providers = [
    provideRouter([]),
    { provide: AuthService, useValue: { isAdmin: signal(false) } },
  ];

  /** The server HTML as a document, to query it the way a scraper does. */
  function parse(html: string): Document {
    return new DOMParser().parseFromString(html, "text/html");
  }

  beforeEach(async () => {
    // The shell pulls in live services; the page's own markup is what is rendered.
    TestBed.overrideComponent(AboutPage, {
      remove: { imports: [AppNavComponent, AppFooterComponent] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    await TestBed.configureTestingModule({ imports: [AboutPage] }).compileComponents();
  });

  it("puts the document's text in the HTML after one read, and hands the answer to the browser", async () => {
    const { html, requests, transferred, init } = await renderOnServer(AboutPage, FOUND, {
      providers,
    });

    expect(requests.map((request) => request.url)).toEqual([
      expect.stringMatching(/\/documents\/public\/about$/),
    ]);
    const page = parse(html);
    expect(page.querySelectorAll("h1")).toHaveLength(1);
    expect([...page.querySelectorAll("h2")].map((h) => h.textContent?.trim())).toEqual(
      expect.arrayContaining(["Projects", "About the team", "Tech Stack & Open Source"]),
    );
    for (const text of ["We build transit tools.", "Alpha Tracker", "Ann Lee", "Angular"]) {
      expect(page.body.textContent, text).toContain(text);
    }
    // The text, not the skeleton, is what the server sends.
    expect(html).not.toContain('data-testid="about-loading"');
    // Without this entry the browser would ask again and flash the skeleton.
    expect(transferred).toEqual([requests[0].url]);
    expect(init.status).toBeUndefined();
  });

  it("sets the description and Open Graph tags in the head, for link-preview scrapers", async () => {
    const { html } = await renderOnServer(AboutPage, FOUND, { providers });

    const head = parse(html).head;
    const content = (selector: string) =>
      head.querySelector(selector)?.getAttribute("content") ?? null;
    expect(content('meta[property="og:title"]')).toBe("MLPTF | About");
    expect(content('meta[property="og:type"]')).toBe("website");
    expect(content('meta[name="description"]')).toContain("About the MLPTF community platform");
    expect(content('meta[property="og:description"]')).toBe(content('meta[name="description"]'));
  });

  it("serializes HTML a browser parses back into the same body, so hydration finds the DOM it expects (NG0500)", async () => {
    const { html } = await renderOnServer(AboutPage, FOUND, { providers });

    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  it("renders the error state with a 503 and sends nothing to the browser when the read fails", async () => {
    const { html, transferred, init } = await renderOnServer(
      AboutPage,
      (request) => throwError(() => new HttpErrorResponse({ status: 500, url: request.url })),
      { providers },
    );

    expect(html).toContain("Couldn't load the about page");
    expect(init.status).toBe(503);
    expect(transferred).toEqual([]);
  });

  it("renders the empty message with a 200 when the document does not exist", async () => {
    const { html, init } = await renderOnServer(
      AboutPage,
      (request) => throwError(() => new HttpErrorResponse({ status: 404, url: request.url })),
      { providers },
    );

    expect(html).toContain("Nothing has been published on this page yet.");
    expect(init.status).toBeUndefined();
  });
});
