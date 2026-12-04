import { Component, provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { describe, expect, it } from "vitest";

import { HlmCombobox } from "../combobox/combobox";
import { HlmNativeSelect } from "../select/native-select";
import { HlmInput } from "./input";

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

@Component({
  imports: [HlmInput, HlmNativeSelect, HlmCombobox],
  template: `
    <input hlmInput aria-label="Name" data-testid="input" />
    <textarea hlmInput aria-label="Notes" data-testid="textarea"></textarea>
    <select hlmSelect aria-label="Status" data-testid="select">
      <option>Normal</option>
    </select>
    <hlm-combobox aria-label="Vehicle" data-testid="combobox" />
  `,
})
class FieldsHostComponent {}

/** Tailwind font-size utilities under 16px, with or without a breakpoint prefix. */
const SMALL_TEXT = /(?:^|\s)(?:[\w-]+:)*text-(?:xs|sm|\[(?:1[0-5]|\d)px\])(?=\s|$)/;

/**
 * iOS Safari zooms the page when a focused field's text is under 16px, and often stays zoomed (audit
 * F158). Every text field the app draws, its select and the combobox therefore use 16px text.
 */
describe("form fields", () => {
  it.each(["input", "textarea", "select", "combobox"])("render %s text at 16px", async (id) => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(FieldsHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const host = (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${id}"]`);
    const field = id === "combobox" ? host?.querySelector("input") : host;
    const classes = field?.getAttribute("class") ?? "";

    expect(classes.split(/\s+/)).toContain("text-base");
    expect(classes).not.toMatch(SMALL_TEXT);
  });

  it("are never shrunk under 16px where the app uses them", () => {
    const FIELD = /<(?:input|textarea|select|hlm-combobox)\b[^>]*>/gs;
    const offenders = fs
      .readdirSync("src/app", { recursive: true, encoding: "utf8" })
      .filter((path) => /\.(ts|html)$/.test(path) && !path.endsWith(".spec.ts"))
      .flatMap((path) =>
        [...fs.readFileSync(`src/app/${path}`, "utf8").matchAll(FIELD)]
          .map(([tag]) => tag)
          .filter((tag) => /hlmInput|hlmSelect|<hlm-combobox/.test(tag))
          .filter((tag) => SMALL_TEXT.test(/\sclass="([^"]*)"/.exec(tag)?.[1] ?? ""))
          .map((tag) => `${path}: ${tag.replace(/\s+/g, " ")}`),
      );

    expect(offenders).toEqual([]);
  });
});
