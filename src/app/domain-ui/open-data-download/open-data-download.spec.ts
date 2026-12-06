import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { environment } from "../../../environments/environment";
import { OpenDataDownload } from "./open-data-download";

async function render(): Promise<HTMLElement> {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(OpenDataDownload);
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

const textOf = (el: Element) => el.textContent?.replace(/\s+/g, " ").trim();

describe("OpenDataDownload", () => {
  // The test build points at the local API, so a host written into the component would match it.
  // A backend of its own makes only a link built from `environment.backendUrl` pass. The component
  // reads it when it is created, and every spec file shares this module, so put it back after.
  const buildBackendUrl = environment.backendUrl;
  beforeEach(() => {
    environment.backendUrl = "https://backend.example.test/";
  });
  afterEach(() => {
    environment.backendUrl = buildBackendUrl;
  });

  it("links the equipment list on the backend the build points at", async () => {
    const host = await render();

    const link = host.querySelector('[data-testid="open-data-link"]')!;
    // A plain link on purpose: a script could read the body but none of the X-Export-* headers.
    expect(link.getAttribute("href")).toBe("https://backend.example.test/operation/equipment.csv");
    expect(textOf(link)).toBe("Download the equipment list (CSV)");
  });

  it("names the licence, linked, and credits OpenStreetMap beside it", async () => {
    const host = await render();

    const licence = host.querySelector('[data-testid="odbl-link"]')!;
    expect(licence.getAttribute("href")).toBe("https://opendatacommons.org/licenses/odbl/1-0/");
    expect(licence.getAttribute("target")).toBe("_blank");
    expect(licence.getAttribute("rel")).toBe("noopener noreferrer");
    expect(textOf(licence)).toBe("Open Database Licence (ODbL) 1.0 (opens in new tab)");

    expect(host.querySelector('[data-testid="osm-credit"]')?.getAttribute("href")).toBe(
      "https://www.openstreetmap.org/copyright",
    );
  });
});
