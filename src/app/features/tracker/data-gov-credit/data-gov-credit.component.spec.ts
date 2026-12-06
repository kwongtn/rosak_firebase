import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { describe, expect, it } from "vitest";

import { DataGovCreditComponent } from "./data-gov-credit.component";

describe("DataGovCreditComponent", () => {
  it("credits data.gov.my under CC BY 4.0, both links opening in a new tab without the opener", async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(DataGovCreditComponent);
    await fixture.whenStable();
    const credit = fixture.nativeElement as HTMLElement;

    expect(credit.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Transit data: data.gov.my (opens in new tab) (CC BY 4.0 (opens in new tab))",
    );
    expect(
      Array.from(credit.querySelectorAll("a")).map((link) => ({
        href: link.getAttribute("href"),
        target: link.getAttribute("target"),
        rel: link.getAttribute("rel"),
      })),
    ).toEqual([
      {
        href: "https://developer.data.gov.my/realtime-api/gtfs-static",
        target: "_blank",
        rel: "noopener noreferrer",
      },
      {
        href: "https://creativecommons.org/licenses/by/4.0/",
        target: "_blank",
        rel: "noopener noreferrer",
      },
    ]);
  });
});
