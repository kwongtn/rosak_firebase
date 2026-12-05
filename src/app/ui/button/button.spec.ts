import { Component, provideZonelessChangeDetection, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { beforeEach, describe, expect, it } from "vitest";

import { hlm } from "../utils/hlm";
import { HlmButton, buttonVariants } from "./button";

@Component({
  imports: [HlmButton],
  template: `
    <form data-testid="form" (submit)="$event.preventDefault(); submits = submits + 1">
      <button hlmBtn data-testid="plain">Plain</button>
      <button hlmBtn type="submit" data-testid="submit">Submit</button>
      <button hlmBtn [type]="dynamicType()" data-testid="dynamic">Dynamic</button>
    </form>
    <a hlmBtn href="/somewhere" data-testid="anchor">Link</a>
  `,
})
class HostComponent {
  submits = 0;
  readonly dynamicType = signal<"button" | "submit" | "reset">("reset");
}

describe("HlmButton type", () => {
  let fixture: ComponentFixture<HostComponent>;

  const el = (testId: string): HTMLElement => {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[data-testid="${testId}"]`,
    );
    if (!found) throw new Error(`no [data-testid="${testId}"]`);
    return found;
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
  });

  it("defaults a button to type=button", () => {
    expect(el("plain").getAttribute("type")).toBe("button");
  });

  it("lets a consumer ask for type=submit, as an attribute or a binding", async () => {
    expect(el("submit").getAttribute("type")).toBe("submit");
    expect(el("dynamic").getAttribute("type")).toBe("reset");

    fixture.componentInstance.dynamicType.set("submit");
    await fixture.whenStable();
    expect(el("dynamic").getAttribute("type")).toBe("submit");
  });

  it("does not submit the enclosing form from a default button, but does from type=submit", () => {
    el("plain").click();
    expect(fixture.componentInstance.submits).toBe(0);

    el("submit").click();
    expect(fixture.componentInstance.submits).toBe(1);
  });

  it("leaves an anchor without a type attribute", () => {
    expect(el("anchor").hasAttribute("type")).toBe(false);
  });
});

/** A Tailwind length class in px (one spacing step is 4px): `h-11` is 44. */
function lengthPx(classes: string, utility: "min-h" | "size"): number {
  const steps = new RegExp(`(?:^|\\s)${utility}-(\\d+)(?=\\s|$)`).exec(classes)?.[1];
  if (steps === undefined) throw new Error(`no ${utility}-N in "${classes}"`);
  return Number(steps) * 4;
}

describe("HlmButton sizes", () => {
  it("offers a 44px main button for touch (WCAG 2.5.5, product spec 9.4)", () => {
    expect(lengthPx(buttonVariants({ size: "xl" }), "min-h")).toBe(44);
  });

  it("grows that button with its words, so 200% text stays inside it (WCAG 1.4.4, 1.4.10)", () => {
    const classes = hlm(buttonVariants({ size: "xl" })).split(" ");
    expect(classes.filter((name) => /^h-/.test(name))).toEqual([]);
    expect(classes).toContain("whitespace-normal");
    expect(classes).not.toContain("whitespace-nowrap");
    // Never wider than what holds it, so long words wrap instead of running off a 320px screen.
    expect(classes).toContain("max-w-full");
    // And its icon keeps its size: a crowded flex row would shrink the icon to nothing first.
    expect(classes).toContain("[&_ng-icon]:shrink-0");
  });

  it("keeps every icon size, the ones flag buttons use, at least 24px (WCAG 2.5.8)", () => {
    for (const size of ["icon", "icon-sm"] as const) {
      expect(lengthPx(buttonVariants({ size }), "size"), size).toBeGreaterThanOrEqual(24);
    }
  });
});
