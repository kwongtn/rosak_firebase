import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { describe, expect, it } from "vitest";

import { textOf } from "../../../../testing/fault-harness";
import { StationFinderCardComponent } from "./station-finder-card.component";

async function createCard(flag: boolean | "fails" | "unanswered") {
  await TestBed.configureTestingModule({
    imports: [StationFinderCardComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  }).compileComponents();
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(StationFinderCardComponent);
  fixture.detectChanges();
  TestBed.tick();
  const request = http.expectOne((r) => String(r.body?.query).includes("query AssetFlag"));
  if (flag === "fails") request.flush({ message: "boom" }, { status: 500, statusText: "Error" });
  else if (flag !== "unanswered") request.flush({ data: { assetRules: { enabled: flag } } });
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
  }
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  return { host, link: () => host.querySelector("a") };
}

describe("StationFinderCardComponent", () => {
  it.each([[false], ["unanswered" as const]])(
    "renders nothing, not even a box, while the flag is %s",
    async (flag) => {
      const { host } = await createCard(flag);

      expect(host.children).toHaveLength(0);
      expect(textOf(host)).toBe("");
      // The host takes no place in the page's column, so there is no empty gap.
      expect(host.classList).toContain("contents");
    },
  );

  it.each([[true], ["fails" as const]])(
    "links to the finder while the flag is %s",
    async (flag) => {
      const { link } = await createCard(flag);

      expect(link()?.getAttribute("href")).toBe("/station");
      expect(link()?.getAttribute("data-testid")).toBe("home-station-finder");
      expect(textOf(link())).toContain("Lifts and escalators");
      expect(textOf(link())).toContain("Check a station before you travel");
    },
  );
});
