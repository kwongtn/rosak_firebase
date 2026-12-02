import { afterEach, beforeEach, vi } from "vitest";

import { METHODOLOGY_CONSTANTS } from "../../../core/methodology/methodology.constants";
import {
  metricDoc,
  renderMethodologyCopy,
} from "../../../core/methodology/methodology-render.util";
import { mytInstant, naiveMyt, SPEC_ZONES } from "../../../../testing/naive-myt";
import type { LineStatusHourBucket } from "./home-history.queries";
import {
  HEAT_INTENSITY_CLASSES,
  HEAT_INTENSITY_STEPS,
  HISTORY_BUCKETS_PER_DAY,
  MIN_HISTORY_BAR_PERCENT,
  SERVICE_DAY_LABEL,
  SERVICE_DAY_START_HOUR,
  heatCellClass,
  heatIntensityClass,
  heatIntensityStep,
  heatLegendEntries,
  historyActiveHours,
  historyBarClass,
  historyBarHeightPct,
  historyBarTitle,
  historyBreakdownPhrase,
  historySummaryLabel,
  historyTotal,
  busiestBucket,
  currentServiceBucketIndex,
  reportsPhrase,
  serviceHourLabel,
  serviceHourRangeLabel,
} from "./status-history-display.util";
import { PASSENGER_SCALE } from "./status-info.util";

/**
 * 03:00 MYT, the service day's first bucket, written with its offset so the fixture is the same
 * instant whatever timezone the suite runs in. The API itself sends no offset: its naive shape is
 * covered by the zone matrix at the end of this file.
 */
const HOUR_03 = "2026-09-21T19:00:00+00:00";
const HOUR_04 = "2026-09-21T20:00:00+00:00";
const HOUR_05 = "2026-09-21T21:00:00+00:00";

function bucket(
  count: number,
  overrides: Partial<LineStatusHourBucket> = {},
): LineStatusHourBucket {
  return {
    hourStart: HOUR_03,
    hourEnd: HOUR_04,
    count,
    dominantStatus: count > 0 ? "NORMAL" : null,
    statusCounts: count > 0 ? [{ status: "NORMAL", count }] : [],
    ...overrides,
  };
}

describe("status-history-display.util: hour labels", () => {
  it("labels an hour in Malaysia time, not the viewer's own zone", () => {
    // 19:00 UTC IS 03:00 the next day in MYT. A viewer in, say, UTC+0 must still line the bar up with
    // the hour the backend bucketed it into, which is why the formatter pins the zone rather than
    // reading the runtime's.
    expect(serviceHourLabel(HOUR_03)).toBe("03");
    expect(serviceHourLabel(HOUR_05)).toBe("05");
  });

  it("renders a bucket as the range a reader reads it as", () => {
    expect(serviceHourRangeLabel(HOUR_03, HOUR_04)).toBe("03:00–04:00");
    // The range's END label comes from the next bucket's start, so the service day's last bucket
    // reads "01:00–02:00" rather than rolling over into a "24" the reader has never seen.
    expect(serviceHourRangeLabel("2026-09-21T17:00:00+00:00", "2026-09-21T18:00:00+00:00")).toBe(
      "01:00–02:00",
    );
  });

  it("pluralises the one phrase every history surface shares", () => {
    expect(reportsPhrase(0)).toBe("0 reports");
    expect(reportsPhrase(1)).toBe("1 report");
    expect(reportsPhrase(2)).toBe("2 reports");
  });
});

describe("status-history-display.util: bar height", () => {
  it("scales to the busiest hour in the SAME series and never to a constant", () => {
    // A self-relative scale is what lets a quiet network render as a quiet network; an absolute one
    // would flatten every widget to hairlines the moment a busy hour leaves the window.
    expect(historyBarHeightPct(10, 10)).toBe(100);
    expect(historyBarHeightPct(5, 10)).toBe(50);
    expect(historyBarHeightPct(1, 10)).toBe(10);
  });

  it("gives a lone report a visible stub instead of a hairline", () => {
    // Without the floor, one report against a hundred renders sub-pixel and reads as "nothing".
    // The floor owns everything up to it, including a true 6%: 6% of the bar and "the floor" are the
    // same height, so the visible difference starts above it.
    expect(historyBarHeightPct(1, 100)).toBe(MIN_HISTORY_BAR_PERCENT);
    expect(historyBarHeightPct(5, 100)).toBe(MIN_HISTORY_BAR_PERCENT);
    expect(historyBarHeightPct(10, 100)).toBe(10);
    expect(historyBarHeightPct(20, 100)).toBe(20);
  });

  it("draws an empty hour at zero, because 'nobody reported' is not a sliver of activity", () => {
    expect(historyBarHeightPct(0, 10)).toBe(0);
    expect(historyBarHeightPct(0, 0)).toBe(0);
    // A division by zero must not be what decides whether the page renders.
    expect(Number.isNaN(historyBarHeightPct(5, 0))).toBe(false);
    expect(historyBarHeightPct(5, 0)).toBe(0);
  });
});

describe("status-history-display.util: one bucket's label", () => {
  it("carries the range, the total and the per-status tally in one string", () => {
    const title = historyBarTitle(
      bucket(4, {
        dominantStatus: "BUSY",
        statusCounts: [
          { status: "BUSY", count: 1 },
          { status: "CROWDED", count: 3 },
        ],
      }),
    );

    expect(title).toBe("03:00–04:00 · 4 reports · Busy 1, Crowded 3");
  });

  it("singularises a single report in the label", () => {
    expect(historyBarTitle(bucket(1))).toBe("03:00–04:00 · 1 report · Normal 1");
  });

  it("omits the tally for an hour nobody reported, rather than inventing one", () => {
    expect(historyBarTitle(bucket(0))).toBe("03:00–04:00 · 0 reports");
    expect(historyBreakdownPhrase(bucket(0))).toBe("");
  });

  it("falls back to the dominant status when the tallies somehow sum to nothing", () => {
    // Defensive: `statusCounts: []` with a non-zero `count` should not happen, but if it does the
    // hour's tooltip must still say what it was rather than lose its only description.
    expect(historyBreakdownPhrase(bucket(2, { dominantStatus: "DELAYED", statusCounts: [] }))).toBe(
      "Delayed 2",
    );
  });

  it("drops zero tallies the way the backend already does", () => {
    expect(
      historyBreakdownPhrase(
        bucket(3, {
          statusCounts: [
            { status: "NORMAL", count: 0 },
            { status: "DELAYED", count: 3 },
          ],
        }),
      ),
    ).toBe("Delayed 3");
  });

  it("colours an hour by its dominant status and an unreported hour as no data", () => {
    expect(historyBarClass(bucket(2, { dominantStatus: "DISRUPTED" }))).toBe(
      "bg-rose-600 dark:bg-rose-500",
    );
    expect(historyBarClass(bucket(0))).toBe("bg-muted");
  });
});

describe("status-history-display.util: series totals", () => {
  const day = [
    bucket(4, { hourStart: HOUR_03, hourEnd: HOUR_04 }),
    bucket(0, { hourStart: HOUR_04, hourEnd: HOUR_05 }),
    bucket(2, { hourStart: HOUR_05, hourEnd: "2026-09-21T22:00:00+00:00" }),
  ];

  it("sums the day's reports and counts only the hours that had any", () => {
    expect(historyTotal(day)).toBe(6);
    expect(historyActiveHours(day)).toBe(2);
    expect(historyTotal([])).toBe(0);
    expect(historyActiveHours([])).toBe(0);
  });

  it("names the earliest hour when two hours tie for the peak", () => {
    // The answer a human gives to "when was it busiest today" is the first such hour, and picking
    // the last one would make the same service day report a different peak depending on the tie.
    const tied = [
      bucket(5, { hourStart: HOUR_03, hourEnd: HOUR_04 }),
      bucket(5, { hourStart: HOUR_05, hourEnd: "2026-09-21T22:00:00+00:00" }),
    ];
    expect(busiestBucket(tied)?.hourStart).toBe(HOUR_03);
    expect(busiestBucket(day)?.hourStart).toBe(HOUR_03);
  });

  it("reports no peak at all for a day with nothing in it", () => {
    expect(busiestBucket([])).toBeNull();
    expect(busiestBucket([bucket(0), bucket(0)])).toBeNull();
  });

  it("summarises a series as one sentence a screen reader can use", () => {
    const label = historySummaryLabel(day, "Rider reports for this line");

    // What, which window, how much, and when the peak was — the four facts the bars and the
    // tooltips convey between them. A screen reader must not be handed 24 disconnected hours.
    expect(label).toContain("Rider reports for this line");
    expect(label).toContain("6 reports in 2 of 3 hours"); // the count of buckets it was given
    expect(label).toContain("Busiest hour 03:00–04:00");
  });

  it("names the window from the first and last bucket the backend sent", () => {
    const wholeDay = (firstHourStart: string) =>
      Array.from({ length: HISTORY_BUCKETS_PER_DAY }, (_, index) => {
        const start = new Date(firstHourStart).getTime() + index * 3_600_000;
        return bucket(index === 0 ? 1 : 0, {
          hourStart: new Date(start).toISOString(),
          hourEnd: new Date(start + 3_600_000).toISOString(),
        });
      });

    expect(historySummaryLabel(wholeDay(HOUR_03), "Network")).toContain(
      "service day 03:00 to 02:00",
    );
    expect(historySummaryLabel(wholeDay(HOUR_03), "Network")).toContain("in 1 of 24 hours");
    // A day the backend started at 05:00 is labelled as it came, whatever the constant says.
    expect(historySummaryLabel(wholeDay(HOUR_05), "Network")).toContain(
      "service day 05:00 to 04:00",
    );
  });

  it("derives the caption for a window with no buckets from the pinned constants", () => {
    expect(SERVICE_DAY_LABEL).toBe("03:00 to 02:00");
  });

  it("gives an empty day its own sentence instead of '0 reports in 0 hours'", () => {
    // "0 reports in 0 hours" reads as a measurement; the honest answer is that there is nothing yet.
    expect(historySummaryLabel([], "Rider reports for this line")).toBe(
      "No rider reports in this service day yet.",
    );
  });

  it("lets a caller own the empty sentence, so two scopes cannot read identically", () => {
    expect(historySummaryLabel([], "Rider reports for this line", "Nothing reported yet.")).toBe(
      "Nothing reported yet.",
    );
  });
});

describe("status-history-display.util: the current hour", () => {
  const HOUR_06 = "2026-09-21T22:00:00+00:00";
  const day = [
    bucket(2, { hourStart: HOUR_03, hourEnd: HOUR_04 }),
    bucket(0, { hourStart: HOUR_04, hourEnd: HOUR_05 }),
    bucket(1, { hourStart: HOUR_05, hourEnd: HOUR_06 }),
  ];

  it("finds the bucket a mid-hour instant belongs to", () => {
    expect(currentServiceBucketIndex(day, new Date("2026-09-21T19:30:00+00:00"))).toBe(0);
    expect(currentServiceBucketIndex(day, new Date("2026-09-21T20:30:00+00:00"))).toBe(1);
    expect(currentServiceBucketIndex(day, new Date("2026-09-21T21:30:00+00:00"))).toBe(2);
  });

  it("matches an instant exactly at an hour's start, including the empty hour", () => {
    // The window is [start, end), so an hour nobody reported is still the current hour — the row
    // label must read "0 this hour" rather than lose the hour altogether.
    expect(currentServiceBucketIndex(day, new Date(HOUR_03))).toBe(0);
    expect(currentServiceBucketIndex(day, new Date(HOUR_04))).toBe(1);
    expect(currentServiceBucketIndex(day, new Date(HOUR_05))).toBe(2);
  });

  it("gives the seam instant to the LATER hour, because the window is half-open", () => {
    // Adjacent buckets share an instant: hour 4's start IS hour 3's end. A closed test would light
    // hour 3 at 04:00 and call the hour that just ended the current one.
    expect(currentServiceBucketIndex(day, new Date(HOUR_04))).not.toBe(0);
    expect(currentServiceBucketIndex(day, new Date(HOUR_05))).not.toBe(1);
  });

  it("answers -1 outside the series rather than clamping to an edge", () => {
    // No bucket means no current hour: an empty series, the day before the first bucket, and the
    // last bucket's own end — which belongs to tomorrow's first bucket, not this one.
    expect(currentServiceBucketIndex([], new Date(HOUR_03))).toBe(-1);
    expect(currentServiceBucketIndex(day, new Date("2026-09-21T18:59:59+00:00"))).toBe(-1);
    expect(currentServiceBucketIndex(day, new Date(HOUR_06))).toBe(-1);
    expect(currentServiceBucketIndex(day, new Date("2026-09-22T02:00:00+00:00"))).toBe(-1);
  });

  it("answers -1 for an unparseable instant rather than throwing while rendering", () => {
    const malformed = [
      bucket(2, { hourStart: "not-an-instant", hourEnd: HOUR_04 }),
      bucket(1, { hourStart: HOUR_05, hourEnd: HOUR_06 }),
    ];
    expect(currentServiceBucketIndex(malformed, new Date(HOUR_05))).toBe(1);
    expect(currentServiceBucketIndex(malformed, new Date("nonsense"))).toBe(-1);
    expect(currentServiceBucketIndex(day, new Date("nonsense"))).toBe(-1);
  });
});

describe("status-history-display.util: the heat grid's two dimensions", () => {
  it("gives a zero cell the muted track and no opacity at all", () => {
    // "No reports" and "one report" must never look the same, so the empty cell is not a faint tint.
    expect(heatCellClass(0, 10, "DISRUPTED")).toBe("bg-muted");
    expect(heatCellClass(0, 10, "DISRUPTED")).not.toContain("opacity-");
  });

  it("colours a populated cell by its dominant status and scales its strength to the grid's peak", () => {
    expect(heatCellClass(10, 10, "DISRUPTED")).toBe("bg-rose-600 dark:bg-rose-500 opacity-100");
    expect(heatCellClass(1, 10, "BUSY")).toContain("bg-blue-500");
    expect(heatCellClass(1, 10, "BUSY")).toContain("opacity-");
    // Never darker than the peak, whatever a malformed count claims.
    expect(heatCellClass(99, 10, "BUSY")).toBe(heatCellClass(10, 10, "BUSY"));
  });

  it("walks the ladder monotonically, so more reports never render fainter", () => {
    const steps = [1, 2, 4, 6, 10].map((count) => heatIntensityClass(heatIntensityStep(count, 10)));
    const indexes = [1, 2, 4, 6, 10].map((count) => heatIntensityStep(count, 10));

    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    expect(new Set(steps).size).toBeGreaterThan(1);
    expect(steps[steps.length - 1]).toBe(HEAT_INTENSITY_CLASSES[HEAT_INTENSITY_CLASSES.length - 1]);
  });

  it("survives a zero peak without dividing by it", () => {
    expect(Number.isNaN(heatIntensityStep(3, 0))).toBe(false);
    expect(heatIntensityStep(3, 0)).toBe(0);
    expect(heatIntensityClass(0)).toBe("");
  });

  it("lists the legend in the backend's own severity order", () => {
    expect(heatLegendEntries().map((entry) => entry.status)).toEqual(PASSENGER_SCALE);
  });
});

describe("status-history-display.util: the published constants", () => {
  it("mirrors the service-day shape the backend buckets into", () => {
    // The registry numbers are what a widget's LABEL says; these are what the backend actually
    // returns. A drift here means a chart that quietly lies about its own window.
    expect(SERVICE_DAY_START_HOUR).toBe(METHODOLOGY_CONSTANTS["SERVICE_DAY_START_HOUR"].value);
    expect(HISTORY_BUCKETS_PER_DAY).toBe(METHODOLOGY_CONSTANTS["SERVICE_DAY_HOURS"].value);
    expect(HEAT_INTENSITY_STEPS).toBe(METHODOLOGY_CONSTANTS["HEAT_INTENSITY_STEPS"].value);
  });

  it("publishes the ladder the heat grid draws", () => {
    expect(HEAT_INTENSITY_CLASSES).toHaveLength(HEAT_INTENSITY_STEPS);
    // Tailwind v4 compiles what it finds as literal text, so an interpolated class would never be
    // emitted. Every rung must therefore be a real, spelled-out utility.
    for (const utility of HEAT_INTENSITY_CLASSES) {
      expect(utility).toMatch(/^opacity-\d+$/);
    }
  });

  it("resolves the service-day tokens inside the history definitions", () => {
    // The rendered sentences must name the SAME window the code labels — the sparkline's copy
    // states both endpoints of it, the row label's restates the start hour because the label is
    // read on its own rather than beside the sparkline.
    const sparkline = renderMethodologyCopy(metricDoc("network.activity-sparkline").definition);
    expect(sparkline).not.toContain("{{");
    expect(sparkline).toContain(`${SERVICE_DAY_START_HOUR}:00`);
    expect(sparkline).toContain(String(HISTORY_BUCKETS_PER_DAY));

    const rowLabel = renderMethodologyCopy(metricDoc("network.line-reports-summary").definition);
    expect(rowLabel).not.toContain("{{");
    expect(rowLabel).toContain(`${SERVICE_DAY_START_HOUR}:00`);
    expect(rowLabel).toContain(String(HISTORY_BUCKETS_PER_DAY));
  });

  it("resolves the intensity-ladder token in the heat grid's own definition", () => {
    const rendered = renderMethodologyCopy(metricDoc("network.heat-strip").definition);
    expect(rendered).not.toContain("{{");
    expect(rendered).toContain(`${HEAT_INTENSITY_STEPS} steps`);
  });
});

/** The service day's 24 buckets as the API writes them (03:00 to 02:00 next morning): naive wall
 * times with no offset, which the `+00:00` fixtures above cannot tell from a real instant. */
function naiveServiceDay(day: string, nextDay: string): LineStatusHourBucket[] {
  const wall = (hour: number) => {
    const time = `${String(hour % 24).padStart(2, "0")}:00:00`;
    return naiveMyt(hour < 24 ? day : nextDay, time);
  };
  return Array.from({ length: HISTORY_BUCKETS_PER_DAY }, (_, index) => {
    const hour = SERVICE_DAY_START_HOUR + index;
    return bucket(index === 0 ? 4 : 0, { hourStart: wall(hour), hourEnd: wall(hour + 1) });
  });
}

describe.each(SPEC_ZONES)(
  "status-history-display.util: the API's naive hour buckets in TZ=%s",
  (tz) => {
    beforeEach(() => {
      vi.stubEnv("TZ", tz);
    });
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    const day = naiveServiceDay("2026-09-24", "2026-09-25");

    it("runs in the zone it names", () => {
      // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
      expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(tz === "UTC" ? 0 : -480);
    });

    it("labels an hour with the wall-clock hour the API wrote (F538)", () => {
      expect(serviceHourLabel(naiveMyt("2026-09-24", "03:00:00"))).toBe("03");
      expect(serviceHourLabel(naiveMyt("2026-09-24", "23:00:00", 500000))).toBe("23");
      expect(serviceHourLabel(naiveMyt("2026-09-25", "00:00:00"))).toBe("00");
    });

    it("reads a bucket as the range the API wrote, across Kuala Lumpur midnight (F538)", () => {
      expect(serviceHourRangeLabel(day[0].hourStart, day[0].hourEnd)).toBe("03:00–04:00");
      expect(serviceHourRangeLabel(day[21].hourStart, day[21].hourEnd)).toBe("00:00–01:00");
      expect(serviceHourRangeLabel(day[23].hourStart, day[23].hourEnd)).toBe("02:00–03:00");
    });

    it("titles a bucket and names the service day with the hours the API wrote (F538)", () => {
      expect(historyBarTitle(day[0])).toBe("03:00–04:00 · 4 reports · Normal 4");

      const summary = historySummaryLabel(day, "Network");
      expect(summary).toContain("service day 03:00 to 02:00");
      expect(summary).toContain("Busiest hour 03:00–04:00");
    });

    it("finds the current hour from the real instant, not a zone-shifted one (F538)", () => {
      expect(currentServiceBucketIndex(day, mytInstant("2026-09-24", "03:00:00"))).toBe(0);
      expect(currentServiceBucketIndex(day, mytInstant("2026-09-24", "11:30:00"))).toBe(8);
      // The seam instant belongs to the later hour.
      expect(currentServiceBucketIndex(day, mytInstant("2026-09-24", "04:00:00"))).toBe(1);
      expect(currentServiceBucketIndex(day, mytInstant("2026-09-25", "02:59:59"))).toBe(23);
    });

    it("answers -1 outside the service day (F538)", () => {
      expect(currentServiceBucketIndex(day, mytInstant("2026-09-24", "02:59:59"))).toBe(-1);
      expect(currentServiceBucketIndex(day, mytInstant("2026-09-25", "03:00:00"))).toBe(-1);
    });
  },
);
