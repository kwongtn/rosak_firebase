import { klDateKey } from "../time/kl-date";
import {
  METRIC_DOCS,
  METHODOLOGY_SECTIONS,
  type MethodologySection,
  type MetricDoc,
} from "./methodology.content";
import { METHODOLOGY_CONSTANTS } from "./methodology.constants";

/** Matches `{{TOKEN}}`; every match must resolve to a constant or throw — none survives render. */
const TOKEN_PATTERN = /\{\{([^{}]+)\}\}/g;

/**
 * The constants flattened to `token → bare value` for interpolation. Computed from
 * `METHODOLOGY_CONSTANTS` on each call so a test (or a future CMS overlay) that mutates a
 * constant is reflected immediately rather than frozen at module load.
 */
export function methodologyTokenValues(): Record<string, number | string> {
  return Object.fromEntries(
    Object.entries(METHODOLOGY_CONSTANTS).map(([token, constant]) => [token, constant.value]),
  );
}

/**
 * Interpolate every `{{TOKEN}}` in `text` from `values` (the registry constants by default).
 * An unknown token throws — the global ErrorHandler is Sentry-backed, and a raw `{{TOKEN}}`
 * must never reach a rider.
 */
export function renderMethodologyCopy(
  text: string,
  values: Record<string, number | string> = methodologyTokenValues(),
): string {
  return text.replace(TOKEN_PATTERN, (_match, token: string) => {
    const value = values[token];
    if (value === undefined) {
      throw new Error(`Unknown methodology token: {{${token}}}`);
    }
    return String(value);
  });
}

/** The metric doc with this id; throws on an unknown id so a typo fails loudly. */
export function metricDoc(id: string): MetricDoc {
  const doc = METRIC_DOCS.find((entry) => entry.id === id);
  if (!doc) {
    throw new Error(`Unknown methodology metric: ${id}`);
  }
  return doc;
}

/**
 * The tooltip-sized copy for one metric: its `summary` when it has one, else its full `definition`.
 * Both go through `renderMethodologyCopy()`, so `{{TOKENS}}` resolve and an unknown token throws.
 * An unknown id throws through `metricDoc()` before any copy is produced.
 */
export function metricTooltip(id: string): string {
  const doc = metricDoc(id);
  return renderMethodologyCopy(doc.summary ?? doc.definition);
}

/** The section with this id; throws on an unknown id so a typo fails loudly. */
export function section(id: string): MethodologySection {
  const found = METHODOLOGY_SECTIONS.find((entry) => entry.id === id);
  if (!found) {
    throw new Error(`Unknown methodology section: ${id}`);
  }
  return found;
}

/**
 * Whether a `lastReviewed` date (ISO `YYYY-MM-DD`) is more than `STALE_REVIEW_MONTHS` before `now`.
 * It marks an entry on the page and never fails a build, because the calendar must not break CI.
 * An unparseable date is not stale.
 *
 * Counted in whole Kuala Lumpur days, the frame the registry is stamped in: the due day is the stamp
 * plus the months, and the entry is stale from the Kuala Lumpur day AFTER it (exactly six months is
 * not yet), so the flag flips at 00:00 MYT. Both sides are UTC-midnight carriers of a calendar day,
 * so the process zone never enters.
 */
export function isReviewStale(lastReviewed: string, now: Date = new Date()): boolean {
  const due = new Date(lastReviewed);
  due.setUTCMonth(due.getUTCMonth() + Number(METHODOLOGY_CONSTANTS["STALE_REVIEW_MONTHS"].value));
  return Date.parse(klDateKey(now.getTime())) > due.getTime();
}
