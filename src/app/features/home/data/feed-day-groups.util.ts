import { klDateKey } from "../../../core/time/kl-date";
import {
  linkDateKey,
  linkDayLabel,
  linkDisplayInstant,
} from "../../insiden/data/link-day-group.util";
import { FeedLink } from "./home-feed-items";
import { incidentDayLabel } from "./incident-notices.util";

export interface FeedDayGroup {
  key: string;
  label: string;
  links: FeedLink[];
}

/** "Today" / "Yesterday" for the Kuala Lumpur days around `todayKey`, else the day as `Thu, 22 Oct`,
 * or "" for an unreadable key. It reads the two day keys and never a `Date`, so no zone moves it. */
function dayLabel(key: string, todayKey: string): string {
  return linkDayLabel(key, todayKey) || (incidentDayLabel(key, "EEE, d MMM") ?? "");
}

/**
 * Groups links (already `occurredAt DESC, id DESC` from the backend) into Kuala Lumpur
 * calendar-day buckets. A day's links merge into one group even when interleaved, preserving
 * first-encounter (newest-first) order; a day with no links never appears. Labels: "Today" /
 * "Yesterday" / `EEE, d MMM`.
 *
 * Every day here is a Kuala Lumpur day, the frame the backend writes its naive datetimes in: the
 * bucket key is `linkDateKey` of the link's instant, and `todayKey` defaults to `klDateKey()`, so the
 * UTC SSR server and a browser in any zone agree on which group is Today.
 *
 * The bucket key is the DISPLAYED instant — `occurredAt ?? created`, the same value
 * `app-link-card` shows — not `created`. This has to agree with the ordering: the backend sorts the
 * feed by `-occurred_at, -id` and windows/aligns its day pages on the same column, so keying on
 * `created` would scatter one calendar day under two headers the moment a rider backdates a report
 * (a link submitted this morning about last night's disruption) and would put a whole day inside a
 * header that names the wrong date. The `?? created` is the same load-bearing fallback the card
 * uses: `occurredAt` is optional on `LinkCardItem` because it is selected per document, so a host
 * or fixture without it must still group, not produce an unparseable `Invalid Date` bucket.
 *
 * Pure and deterministic — the caller supplies `todayKey` (the real Kuala Lumpur day by default) so
 * specs and SSR both pin the reference day.
 */
export function groupFeedLinksByDay(
  links: FeedLink[],
  todayKey: string = klDateKey(),
): FeedDayGroup[] {
  const groups: FeedDayGroup[] = [];
  const byKey = new Map<string, FeedDayGroup>();
  for (const link of links) {
    const key = linkDateKey(linkDisplayInstant(link));
    let group = byKey.get(key);
    if (!group) {
      group = { key, label: dayLabel(key, todayKey), links: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.links.push(link);
  }
  return groups;
}
