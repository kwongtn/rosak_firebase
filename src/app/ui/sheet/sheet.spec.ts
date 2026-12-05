import { Component, provideZonelessChangeDetection, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { expectNoAxeViolations } from "../../../testing/axe";
import { HlmSheet, HlmSheetBody, HlmSheetHeader, HlmSheetTitle } from "./sheet";

@Component({
  imports: [HlmSheetBody],
  template: `<div hlmSheetBody data-testid="body">content</div>`,
})
class BodyHostComponent {}

describe("HlmSheetBody", () => {
  let fixture: ComponentFixture<BodyHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BodyHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(BodyHostComponent);
    fixture.detectChanges();
  });

  function body(): HTMLElement {
    const el = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-testid="body"]',
    );
    if (!el) throw new Error("sheet body not rendered");
    return el;
  }

  it("always scrolls, as the panel's flex child, with no flex column of its own", () => {
    const el = body();
    expect(el.classList.contains("overflow-y-auto")).toBe(true);
    expect(el.classList.contains("overflow-hidden")).toBe(false);
    expect(el.classList.contains("flex-1")).toBe(true);
    expect(el.classList.contains("flex")).toBe(false);
    expect(el.classList.contains("flex-col")).toBe(false);
  });
});

@Component({
  imports: [HlmSheet],
  template: `<hlm-sheet [(open)]="open" side="bottom">content</hlm-sheet>`,
})
class SheetHostComponent {
  readonly open = signal(false);
}

describe("HlmSheet scroll lock", () => {
  let fixture: ComponentFixture<SheetHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SheetHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(SheetHostComponent);
    fixture.detectChanges();
  });

  // The host's own inline overflow would otherwise leak into sibling suites.
  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  it("hides the root scrollbar while open and restores it on close", () => {
    expect(document.documentElement.style.overflow).toBe("");

    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("hidden");

    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
  });

  it("restores the root overflow on destroy", () => {
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    expect(document.documentElement.style.overflow).toBe("hidden");

    fixture.destroy();
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
  });
});

@Component({
  imports: [HlmSheet],
  template: `
    <hlm-sheet [open]="true" [side]="side()" [narrow]="narrow()">
      <p data-testid="content">Content</p>
    </hlm-sheet>
  `,
})
class NarrowHostComponent {
  readonly side = signal<"right" | "bottom" | "full">("bottom");
  readonly narrow = signal(false);
}

describe("HlmSheet narrow", () => {
  let fixture: ComponentFixture<NarrowHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NarrowHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(NarrowHostComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  const panel = (): HTMLElement =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-testid="content"]')!
      .parentElement!;
  const column = ["sm:mx-auto", "sm:max-w-lg", "sm:border-x"];

  it("makes a bottom sheet a centred column from sm up, so its Close sits beside the content", () => {
    fixture.componentInstance.narrow.set(true);
    fixture.detectChanges();
    for (const name of column) expect(panel().classList).toContain(name);
    expect(panel().classList).toContain("inset-x-0");
  });

  // Opt-in: no other sheet's panel, and so no other sheet's Close, moves.
  it("leaves a bottom sheet without it at the full width", () => {
    for (const name of column) expect(panel().classList).not.toContain(name);
  });

  for (const side of ["right", "full"] as const) {
    it(`changes nothing on a ${side} sheet`, () => {
      fixture.componentInstance.side.set(side);
      fixture.detectChanges();
      const plain = panel().className;
      fixture.componentInstance.narrow.set(true);
      fixture.detectChanges();
      expect(panel().className).toBe(plain);
    });
  }
});

@Component({
  imports: [HlmSheet],
  template: `
    <hlm-sheet [(open)]="open" side="bottom">
      <button type="button" data-testid="inside">Inside</button>
    </hlm-sheet>
  `,
})
class TrapHostComponent {
  readonly open = signal(true);
}

describe("HlmSheet once closed", () => {
  let fixture: ComponentFixture<TrapHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TrapHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(TrapHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  const host = () => fixture.nativeElement as HTMLElement;
  /** The two focus-trap anchors CDK puts on either side of the panel. */
  const anchors = () => Array.from(host().querySelectorAll<HTMLElement>(".cdk-focus-trap-anchor"));
  const panel = () => host().querySelector<HTMLElement>('[data-testid="inside"]')!.parentElement!;

  async function setOpen(open: boolean): Promise<void> {
    fixture.componentInstance.open.set(open);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it("takes the trap's anchors out of the tab order and makes the panel inert", async () => {
    expect(anchors()).toHaveLength(2);
    expect(anchors().map((anchor) => anchor.getAttribute("tabindex"))).toEqual(["0", "0"]);
    expect(panel().hasAttribute("inert")).toBe(false);

    await setOpen(false);

    // Still mounted, so it can slide out, but Tab can no longer land on an anchor that sends focus
    // into the hidden panel, and the panel's content is out of the accessibility tree.
    expect(anchors()).toHaveLength(2);
    expect(anchors().some((anchor) => anchor.hasAttribute("tabindex"))).toBe(false);
    expect(panel().hasAttribute("inert")).toBe(true);
  });

  it("puts both back when it opens again", async () => {
    await setOpen(false);
    await setOpen(true);

    expect(anchors().map((anchor) => anchor.getAttribute("tabindex"))).toEqual(["0", "0"]);
    expect(panel().hasAttribute("inert")).toBe(false);
  });
});

@Component({
  imports: [HlmSheet, HlmSheetHeader, HlmSheetTitle],
  template: `
    <button type="button" data-testid="opener">Open</button>
    <button type="button" data-testid="elsewhere">Elsewhere</button>
    <hlm-sheet [(open)]="open" side="bottom">
      <div hlmSheetHeader>
        <h2 hlmSheetTitle>Account</h2>
      </div>
      <button type="button" data-testid="inside">Inside</button>
    </hlm-sheet>
  `,
})
class DialogHostComponent {
  readonly open = signal(false);
}

describe("HlmSheet as a modal dialog", () => {
  let fixture: ComponentFixture<DialogHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DialogHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  const host = () => fixture.nativeElement as HTMLElement;
  const byTestId = (id: string) => host().querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
  const panel = () => byTestId("inside").parentElement!;
  const closeButton = () =>
    host().querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]');

  async function setOpen(open: boolean): Promise<void> {
    fixture.componentInstance.open.set(open);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it("does not slide or fade for a rider who asked for less motion", async () => {
    await setOpen(true);

    // The panel and the scrim behind it.
    const moving = [panel(), panel().parentElement!.querySelector<HTMLElement>(".inset-0")!];
    for (const layer of moving) {
      expect(layer.classList).toContain("motion-reduce:transition-none");
    }
  });

  it("is a modal dialog named by its title while open", async () => {
    await setOpen(true);

    expect(panel().getAttribute("role")).toBe("dialog");
    expect(panel().getAttribute("aria-modal")).toBe("true");
    const titleId = panel().getAttribute("aria-labelledby");
    expect(titleId).toBeTruthy();
    expect(document.getElementById(titleId!)?.textContent?.trim()).toBe("Account");
  });

  it("is no dialog while closed, so the hidden panel announces nothing", async () => {
    await setOpen(true);
    await setOpen(false);

    expect(panel().hasAttribute("role")).toBe(false);
    expect(panel().hasAttribute("aria-modal")).toBe(false);
    expect(panel().hasAttribute("inert")).toBe(true);
  });

  it("has a Close button that closes it", async () => {
    await setOpen(true);
    expect(closeButton()).not.toBeNull();

    closeButton()!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.open()).toBe(false);
  });

  // The trap's auto-capture focuses the first tabbable element. Close first would pull focus off a
  // field the form focuses itself (the spotting sheet), and the combobox's deferred blur then shut
  // the list the rider's next click opened. Last in the DOM, as shadcn's sheet has it.
  it("puts Close after its content, so opening focuses the first control rather than Close", async () => {
    await setOpen(true);

    const after = byTestId("inside").compareDocumentPosition(closeButton()!);
    expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("closes on Escape", async () => {
    await setOpen(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.open()).toBe(false);
  });

  it("gives focus back to the control that opened it", async () => {
    byTestId("opener").focus();
    await setOpen(true);
    byTestId("inside").focus();

    await setOpen(false);

    expect(document.activeElement).toBe(byTestId("opener"));
  });

  it("does so on every close, not only the first", async () => {
    byTestId("opener").focus();
    await setOpen(true);
    byTestId("inside").focus();
    await setOpen(false);

    byTestId("elsewhere").focus();
    await setOpen(true);
    byTestId("inside").focus();
    await setOpen(false);

    expect(document.activeElement).toBe(byTestId("elsewhere"));
  });

  it("leaves focus alone when the page already moved it out of the sheet before closing", async () => {
    byTestId("opener").focus();
    await setOpen(true);
    // A consumer that sends focus somewhere on purpose (the alert bell focusing itself) wins.
    byTestId("elsewhere").focus();

    await setOpen(false);

    expect(document.activeElement).toBe(byTestId("elsewhere"));
  });
});

@Component({
  imports: [HlmSheet],
  template: `
    <button type="button" data-testid="opener">Report</button>
    @if (secondFirst()) {
      <hlm-sheet [(open)]="second">
        <button type="button" data-testid="inside-second">Second</button>
      </hlm-sheet>
    }
    <hlm-sheet [(open)]="first">
      <button type="button" data-testid="inside-first">First</button>
    </hlm-sheet>
    @if (!secondFirst()) {
      <hlm-sheet [(open)]="second">
        <button type="button" data-testid="inside-second">Second</button>
      </hlm-sheet>
    }
  `,
})
class HandOffHostComponent {
  readonly first = signal(false);
  readonly second = signal(false);
  readonly secondFirst = signal(false);
}

// The report chooser closes itself as it opens the sheet the rider picked, in one tick. Whichever of
// the two sheets reacts first, closing the second must return focus to what opened the chooser, not
// to a tile inside the closed chooser.
describe.each([
  ["after", false],
  ["before", true],
])("HlmSheet handing over to a sheet placed %s it", (_place, secondFirst) => {
  let fixture: ComponentFixture<HandOffHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HandOffHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HandOffHostComponent);
    fixture.componentInstance.secondFirst.set(secondFirst);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  const byTestId = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it("returns focus past the first sheet to the original opener", async () => {
    const host = fixture.componentInstance;
    byTestId("opener").focus();
    host.first.set(true);
    await settle();
    byTestId("inside-first").focus();

    host.second.set(true);
    host.first.set(false);
    await settle();
    byTestId("inside-second").focus();

    host.second.set(false);
    await settle();

    expect(document.activeElement).toBe(byTestId("opener"));
  });
});

/** Node's fs, typed by hand: the runner is Node, but the spec type-check has no Node types. */
const fs = (
  globalThis as unknown as {
    process: {
      getBuiltinModule(id: "node:fs"): {
        readdirSync(path: string, options: { recursive: true; encoding: "utf8" }): string[];
        readFileSync(path: string, encoding: "utf8"): string;
      };
    };
  }
).process.getBuiltinModule("node:fs");

describe("HlmSheet consumers", () => {
  // shortcut: counts tags in source text, so a sheet whose title lives in a child component would
  // need an exception here; none does today.
  it("name every sheet's dialog with an hlmSheetTitle heading", () => {
    const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
    const unnamed = fs
      .readdirSync("src/app", { recursive: true, encoding: "utf8" })
      .filter((path) => /\.(ts|html)$/.test(path) && !path.endsWith(".spec.ts"))
      .filter((path) => !path.startsWith("ui/sheet/"))
      .filter((path) => {
        const source = fs.readFileSync(`src/app/${path}`, "utf8");
        return count(source, /<hlm-sheet\b/g) > count(source, /<h[1-6]\s[^>]*\bhlmSheetTitle\b/g);
      });

    expect(unnamed).toEqual([]);
  });
});

describe("HlmSheet accessibility", () => {
  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  it("has no structural axe violations while open", async () => {
    await TestBed.configureTestingModule({
      imports: [DialogHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await fixture.whenStable();

    await expectNoAxeViolations(fixture);
  });
});
