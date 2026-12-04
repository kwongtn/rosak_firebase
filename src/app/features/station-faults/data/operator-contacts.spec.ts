import { describe, expect, it } from "vitest";

import { mytInstant } from "../../../../testing/naive-myt";
import {
  LINE_OPERATOR,
  OPERATORS,
  operatorMessage,
  operatorNames,
  operatorsFor,
  whatsappLink,
} from "./operator-contacts";

/** The local seed's line codes (backend `operation.Line.code`), by owner decision Q7. */
const SEED_CODES: Array<[string, string | undefined]> = [
  ["LRT AGL", "Rapid KL"],
  ["LRT SPL", "Rapid KL"],
  ["LRT KJL", "Rapid KL"],
  ["MRL", "Rapid KL"],
  ["MRT KGL", "Rapid KL"],
  ["MRT PYL", "Rapid KL"],
  ["LRT SAL", "Rapid KL"],
  ["BRT SBL", "Rapid KL"],
  ["KTMK-PKL", "KTMB"],
  ["KTMK-SRL", "KTMB"],
  ["KTMK-PBL", "KTMB"],
  ["KTMK-PRL", "KTMB"],
  ["KTM ETS", "KTMB"],
  ["ERL", "ERL"],
  ["Skypark", undefined],
  ["KTMB Loco", undefined],
];

describe("LINE_OPERATOR", () => {
  it.each(SEED_CODES)("%s is %s", (code, operator) => {
    const id = LINE_OPERATOR[code];
    expect(id ? OPERATORS[id].name : undefined).toBe(operator);
  });

  it("has no entry beyond the seed's codes", () => {
    expect(Object.keys(LINE_OPERATOR).sort()).toEqual(
      SEED_CODES.filter(([, operator]) => operator)
        .map(([code]) => code)
        .sort(),
    );
  });
});

describe("OPERATORS: numbers and hours exactly as the spec's table", () => {
  it.each([
    [
      "rapid-kl",
      "Rapid KL",
      "03-7885 2585",
      "+60378852585",
      "60378852585",
      "6am to midnight daily",
    ],
    ["ktmb", "KTMB", "03-9779 1200", "+60397791200", null, "7am to 10pm"],
    ["erl", "ERL", "03-2267 8000", "+60322678000", null, "Monday to Friday, 8.30am to 6pm"],
  ] as const)("%s", (id, name, phone, tel, whatsapp, hours) => {
    expect(OPERATORS[id]).toEqual({ id, name, phone, tel, whatsapp, hours });
  });
});

describe("operatorsFor", () => {
  const KL_SENTRAL = [
    { id: "4", code: "LRT KJL" },
    { id: "8", code: "ERL" },
    { id: "6", code: "KTMK-PKL" },
    { id: "11", code: "Skypark" },
    { id: "1", code: "MRL" },
  ];
  const names = (lineIds: Array<string | null>, lines = KL_SENTRAL) =>
    operatorsFor(lineIds, lines).map((operator) => operator.name);

  it.each([
    ["a unit on a Rapid line", ["4"], ["Rapid KL"]],
    ["a unit on the ERL", ["8"], ["ERL"]],
    [
      "a unit with no known line: every operator, in line order",
      [null],
      ["Rapid KL", "ERL", "KTMB"],
    ],
    ["a line with no entry shows no contact", ["11"], []],
    ["a line that does not serve the station", ["99"], []],
    ["several units, each operator once", ["1", "4", "6"], ["Rapid KL", "KTMB"]],
    ["no units", [], []],
  ])("%s", (_, lineIds, expected) => {
    expect(names(lineIds)).toEqual(expected);
  });
});

describe("operatorNames", () => {
  it.each([
    [[], ""],
    [["rapid-kl"], "Rapid KL"],
    [["rapid-kl", "ktmb"], "Rapid KL or KTMB"],
    [["rapid-kl", "ktmb", "erl"], "Rapid KL, KTMB or ERL"],
  ] as const)("%j", (ids, expected) => {
    expect(operatorNames(ids.map((id) => OPERATORS[id]))).toBe(expected);
  });
});

describe("WhatsApp", () => {
  const at = mytInstant("2026-12-05", "08:10:00").getTime();

  it("prefills a message naming the station, the unit and the time", () => {
    expect(operatorMessage("tell", "Pasar Seni", ["Lift KJ: Ticket level to platform 2"], at)).toBe(
      "Hello. At Pasar Seni station, this is not working: Lift KJ: Ticket level to platform 2. Seen 5 Dec 08:10.",
    );
    expect(operatorMessage("ask", "Pasar Seni", ["Lift A", "Lift B"], at)).toBe(
      "Hello. At Pasar Seni station, is this working now: Lift A; Lift B? Asked 5 Dec 08:10.",
    );
    expect(operatorMessage("ask", "Pasar Seni", [], at)).toBe(
      "Hello. At Pasar Seni station, are the lifts working now? Asked 5 Dec 08:10.",
    );
  });

  it("links only where the operator has WhatsApp", () => {
    expect(whatsappLink(OPERATORS["rapid-kl"], "Hi & bye?")).toBe(
      "https://wa.me/60378852585?text=Hi%20%26%20bye%3F",
    );
    expect(whatsappLink(OPERATORS.ktmb, "Hi")).toBeNull();
  });
});
