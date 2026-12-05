import { describe, expect, it } from "vitest";

import {
  NOT_SURE,
  checkAddUnit,
  checkLabelSeen,
  emptyAddUnit,
  listedPlaces,
  toggleChoice,
  type AddUnitForm,
} from "./add-unit.util";

const lift = (over: Partial<AddUnitForm> = {}): AddUnitForm => ({
  ...emptyAddUnit(),
  kind: "LIFT",
  levels: ["STREET", "CONCOURSE"],
  ...over,
});

const check = (form: AddUnitForm, problems = 1) =>
  checkAddUnit(form, { stationId: "7", problemCount: problems });

describe("toggleChoice", () => {
  it.each([
    { label: "adds a choice", start: [], value: "STREET", on: true, out: ["STREET"] },
    {
      label: "removes a choice",
      start: ["STREET", "PLATFORM"],
      value: "STREET",
      on: false,
      out: ["PLATFORM"],
    },
    {
      label: "'Not sure' clears the others",
      start: ["STREET", "PLATFORM"],
      value: NOT_SURE,
      on: true,
      out: [NOT_SURE],
    },
    {
      label: "a choice clears 'Not sure'",
      start: [NOT_SURE],
      value: "STREET",
      on: true,
      out: ["STREET"],
    },
    {
      label: "unticking 'Not sure' leaves nothing",
      start: [NOT_SURE],
      value: NOT_SURE,
      on: false,
      out: [],
    },
    {
      label: "a repeat tick is not doubled",
      start: ["STREET"],
      value: "STREET",
      on: true,
      out: ["STREET"],
    },
  ])("$label", ({ start, value, on, out }) => {
    expect(toggleChoice(start, value, on)).toEqual(out);
  });
});

describe("checkAddUnit", () => {
  it("builds the smallest input a lift needs", () => {
    expect(check(lift())).toEqual({
      errors: {},
      input: { stationId: "7", kind: "LIFT", levels: ["STREET", "CONCOURSE"] },
      problem: null,
      labelSeen: null,
    });
  });

  it("asks for the class and the floors before anything else", () => {
    const { input, errors } = check(emptyAddUnit());
    expect(input).toBeNull();
    expect(errors).toEqual({
      kind: "Choose lift or escalator.",
      levels: "Choose the floors it connects, or Not sure.",
    });
  });

  it("sends no floors for 'Not sure'", () => {
    expect(check(lift({ levels: [NOT_SURE] })).input?.levels).toEqual([]);
  });

  it("an escalator names its problem when its class has more than one", () => {
    const form = lift({ kind: "ESCALATOR" });
    expect(check(form, 2).errors).toEqual({ problem: "Choose what is wrong with it." });
    expect(check({ ...form, problem: "STOPPED" }, 2)).toMatchObject({
      errors: {},
      problem: "STOPPED",
    });
  });

  it("sends every optional detail it was given, cleaned up", () => {
    const { input, errors } = check(
      lift({
        kind: "ESCALATOR",
        problem: "CLOSED_OFF",
        lineId: "3",
        platforms: ["1", "OTHER"],
        platformOther: " 2a, 10 ",
        entrance: "OTHER",
        entranceOther: " c ",
        goingUp: false,
        insideGates: true,
        floorLabels: "g, l1  B2",
        locationHint: "  Beside the ticket machines ",
      }),
      2,
    );
    expect(errors).toEqual({});
    expect(input).toEqual({
      stationId: "7",
      kind: "ESCALATOR",
      levels: ["STREET", "CONCOURSE"],
      lineId: "3",
      platforms: ["1", "2A", "10"],
      entrance: "C",
      goingUp: false,
      insideGates: true,
      floorLabels: ["G", "L1", "B2"],
      locationHint: "Beside the ticket machines",
    });
  });

  it("leaves out 'Not sure' and the direction of a lift", () => {
    const { input } = check(
      lift({
        lineId: NOT_SURE,
        platforms: [NOT_SURE],
        entrance: NOT_SURE,
        goingUp: true,
        insideGates: NOT_SURE,
      }),
    );
    expect(input).toEqual({ stationId: "7", kind: "LIFT", levels: ["STREET", "CONCOURSE"] });
  });

  it("starts with no answer in any group, 'Not sure' included", () => {
    const form = emptyAddUnit();
    expect([form.goingUp, form.insideGates, form.entrance, form.lineId]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("sends an escalator's 'Not sure' direction as nothing", () => {
    const { input } = check(lift({ kind: "ESCALATOR", problem: "STOPPED", goingUp: NOT_SURE }), 2);
    expect(input).not.toHaveProperty("goingUp");
  });

  it("drops a duplicate platform", () => {
    expect(check(lift({ platforms: ["2", "OTHER"], platformOther: "2" })).input?.platforms).toEqual(
      ["2"],
    );
  });

  it.each([
    { label: "platform 0", over: { platforms: ["OTHER"], platformOther: "0" }, field: "platforms" },
    {
      label: "a platform word",
      over: { platforms: ["OTHER"], platformOther: "East" },
      field: "platforms",
    },
    {
      label: "an empty Other platform",
      over: { platforms: ["OTHER"], platformOther: " " },
      field: "platforms",
    },
    {
      label: "nine platforms",
      over: { platforms: ["OTHER"], platformOther: "1 2 3 4 5 6 7 8 9" },
      field: "platforms",
    },
    {
      label: "a two-letter entrance",
      over: { entrance: "OTHER", entranceOther: "AB" },
      field: "entrance",
    },
    {
      label: "an empty Other entrance",
      over: { entrance: "OTHER", entranceOther: "" },
      field: "entrance",
    },
    { label: "a four-character floor label", over: { floorLabels: "LOBBY" }, field: "floorLabels" },
    { label: "a floor label with a dash", over: { floorLabels: "L-1" }, field: "floorLabels" },
    { label: "seven floor labels", over: { floorLabels: "1 2 3 4 5 6 7" }, field: "floorLabels" },
    {
      label: "a 121-character hint",
      over: { locationHint: "x".repeat(121) },
      field: "locationHint",
    },
    {
      label: "a 121-character plate number",
      over: { labelSeen: "x".repeat(121) },
      field: "labelSeen",
    },
  ])("refuses $label like the model does", ({ over, field }) => {
    const { input, errors } = check(lift(over));
    expect(input).toBeNull();
    expect(Object.keys(errors)).toEqual([field]);
  });

  it("accepts the longest values the model accepts", () => {
    const { input } = check(
      lift({
        platforms: ["OTHER"],
        platformOther: "1 2 3 4 5 6 7 99Z",
        floorLabels: "1 2 3 4 5 ABC",
        locationHint: "x".repeat(120),
      }),
    );
    expect(input?.platforms).toHaveLength(8);
    expect(input?.floorLabels).toHaveLength(6);
    expect(input?.locationHint).toHaveLength(120);
  });
});

describe("listedPlaces: the platform and entrance choices already at the station (spec 6.3)", () => {
  it("lists each once, in reading order, skipping units with none", () => {
    expect(
      listedPlaces([
        { platforms: ["2", "10"], entrance: "B" },
        { platforms: ["1A", "2"], entrance: "" },
        { platforms: [], entrance: "A" },
        { platforms: ["2"], entrance: "B" },
      ]),
    ).toEqual({ platforms: ["1A", "2", "10"], entrances: ["A", "B"] });
  });

  it("is empty for a station with no units", () => {
    expect(listedPlaces([])).toEqual({ platforms: [], entrances: [] });
  });
});

describe("the plate number (labelSeen): what a rider copied, sent beside the unit", () => {
  it("is trimmed and kept out of the unit's details; empty means none", () => {
    const typed = check(lift({ labelSeen: "  PMA KL 1234 " }));
    expect(typed.labelSeen).toBe("PMA KL 1234");
    expect(typed.input).not.toHaveProperty("labelSeen");
    expect(check(lift({ labelSeen: "   " })).labelSeen).toBeNull();
  });

  it("accepts 120 characters and refuses 121, as the backend does", () => {
    expect(checkLabelSeen("x".repeat(120))).toEqual({ value: "x".repeat(120), error: null });
    expect(checkLabelSeen("x".repeat(121))).toEqual({
      value: null,
      error: "Use at most 120 characters (121 now).",
    });
  });
});
