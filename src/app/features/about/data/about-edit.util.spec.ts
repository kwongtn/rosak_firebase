import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SPEC_ZONES } from "../../../../testing/naive-myt";
import { Personnel, Project, PublicAboutDocument } from "./about.model";
import {
  draftFromDoc,
  emptyCommunityProject,
  emptyPersonnel,
  emptyProject,
  emptySocial,
  emptyTechStack,
  filterAndSortProjects,
  filterCommunityProjects,
  filterPersonnel,
  filterTechStacks,
  formatElapsed,
  formatPeriod,
  formatPersonPeriod,
  formatProjectStart,
  sanitizeDraft,
} from "./about-edit.util";

const doc: PublicAboutDocument = {
  aboutProject: "A community platform.",
  projects: [
    { name: "Beta", description: "Later", startDate: "2025-06-01", display: true, status: "beta" },
    {
      name: "Alpha",
      description: "Earlier",
      startDate: "2024-01-15",
      display: true,
      status: "alpha",
    },
    { name: "Hidden", description: "", startDate: "", display: false, status: "planned" },
  ],
  personnel: [
    {
      name: "Second",
      avatar: "",
      title: "",
      description: "",
      display: true,
      retired: false,
      startDate: "",
      endDate: "",
      order: 2,
      socials: [],
    },
    {
      name: "First",
      avatar: "",
      title: "",
      description: "",
      display: true,
      retired: false,
      startDate: "",
      endDate: "",
      order: 1,
      socials: [],
    },
    {
      name: "",
      avatar: "",
      title: "",
      description: "",
      display: true,
      retired: false,
      startDate: "",
      endDate: "",
      order: 3,
      socials: [],
    },
  ],
  techStacks: [
    { name: "Angular", description: "Framework", iconUrl: "", url: "" },
    { name: "PostGIS", description: "Database", iconUrl: "", url: "" },
  ],
  communityProjects: [
    {
      name: "Friendly Tracker",
      description: "A sibling community app",
      iconUrl: "",
      url: "https://example.org/tracker",
    },
    {
      name: "Transit Wiki",
      description: "Community documentation",
      iconUrl: "https://example.org/wiki.png",
      url: "https://example.org/wiki",
    },
  ],
};

describe("draftFromDoc", () => {
  it("defaults missing optional fields so the editor can bind every input", () => {
    const draft = draftFromDoc({
      aboutProject: "x",
      personnel: [{ name: "No extras" }],
    } as unknown as PublicAboutDocument);
    expect(draft.personnel[0].socials).toEqual([]);
    expect(draft.personnel[0].description).toBe("");
    expect(draft.personnel[0].retired).toBe(false);
    expect(draft.personnel[0].startDate).toBe("");
    expect(draft.personnel[0].endDate).toBe("");
    expect(draft.communityProjects).toEqual([]);
    expect(draft.aboutProject).toBe("x");
  });

  it("keeps a legacy row hidden: a missing `display` is not flipped to visible by a save", () => {
    const legacy = {
      aboutProject: "",
      projects: [{ name: "Legacy" }],
      personnel: [{ name: "Old", socials: [{ link: "https://x.test" }] }],
    } as unknown as PublicAboutDocument;
    const draft = draftFromDoc(legacy);
    expect(draft.projects[0].display).toBe(false);
    expect(draft.personnel[0].display).toBe(false);
    const clean = sanitizeDraft(draft);
    expect(clean.projects[0].display).toBe(false);
    expect(clean.personnel[0].display).toBe(false);
  });

  it("defaults a missing name/social name so sanitizeDraft does not throw on a legacy row", () => {
    const legacy = {
      aboutProject: "",
      projects: [{ description: "no name" }],
      personnel: [{ socials: [{ link: "https://x.test" }] }],
    } as unknown as PublicAboutDocument;
    const draft = draftFromDoc(legacy);
    expect(draft.projects[0].name).toBe("");
    expect(draft.personnel[0].socials[0].name).toBe("");
    const clean = sanitizeDraft(draft);
    expect(clean.projects).toEqual([]);
    expect(clean.personnel).toEqual([]);
  });
});

describe("sanitizeDraft", () => {
  it("drops nameless placeholder rows and leaves no undefined values", () => {
    const draft = draftFromDoc(doc);
    draft.projects.push(emptyProject());
    draft.personnel.push(emptyPersonnel(99));
    draft.techStacks.push(emptyTechStack());
    draft.communityProjects.push(emptyCommunityProject());
    draft.personnel[0].socials = [
      emptySocial(),
      { name: "GitHub", link: "https://github.com/x", type: "github" },
    ];
    draft.personnel[0].retired = true;
    draft.personnel[0].startDate = " 2019-03 ";
    draft.personnel[0].endDate = "2021-05";

    const clean = sanitizeDraft(draft);
    expect(clean.projects.map((p) => p.name)).toEqual(["Beta", "Alpha", "Hidden"]);
    expect(clean.personnel.map((p) => p.name)).toEqual(["Second", "First"]);
    expect(clean.techStacks.map((s) => s.name)).toEqual(["Angular", "PostGIS"]);
    expect(clean.communityProjects.map((p) => p.name)).toEqual([
      "Friendly Tracker",
      "Transit Wiki",
    ]);
    // firestore rejects undefined — every field must be defined, empty socials dropped
    expect(clean.personnel[0].socials).toEqual([
      { name: "GitHub", link: "https://github.com/x", type: "github" },
    ]);
    expect(clean.personnel[0].retired).toBe(true);
    expect(clean.personnel[0].startDate).toBe("2019-03");
    expect(clean.personnel[0].endDate).toBe("2021-05");
    expect(JSON.parse(JSON.stringify(clean))).toEqual(clean);
  });
});

describe("filterAndSortProjects", () => {
  it("sorts chronologically and hides display:false", () => {
    const result = filterAndSortProjects(doc.projects, "");
    expect(result.map((p) => p.name)).toEqual(["Alpha", "Beta"]);
  });

  it("matches by name/description case-insensitively", () => {
    expect(filterAndSortProjects(doc.projects, "earlier").map((p) => p.name)).toEqual(["Alpha"]);
    expect(filterAndSortProjects(doc.projects, "beta").map((p) => p.name)).toEqual(["Beta"]);
  });
});

describe("filterPersonnel", () => {
  it("sorts by order and drops unnamed entries", () => {
    const result = filterPersonnel(doc.personnel, "");
    expect(result.map((p) => p.name)).toEqual(["First", "Second"]);
  });

  it("defaults socials to an empty array", () => {
    expect(filterPersonnel(doc.personnel, "")[0].socials).toEqual([]);
  });

  it("normalizes retired/startDate/endDate, defaulting a legacy entry without them", () => {
    const legacy = [
      {
        name: "Legacy",
        avatar: "",
        title: "",
        description: "",
        display: true,
        order: 1,
        socials: [],
      },
    ] as unknown as Personnel[];
    const normalized = filterPersonnel(legacy, "")[0];
    expect(normalized.retired).toBe(false);
    expect(normalized.startDate).toBe("");
    expect(normalized.endDate).toBe("");

    const dated = filterPersonnel(
      [{ ...doc.personnel[0], retired: true, startDate: "2020-02", endDate: "2022-11" }],
      "",
    )[0];
    expect(dated.retired).toBe(true);
    expect(dated.startDate).toBe("2020-02");
    expect(dated.endDate).toBe("2022-11");
  });
});

describe("filterTechStacks", () => {
  it("matches name and description", () => {
    expect(filterTechStacks(doc.techStacks, "Framework").map((s) => s.name)).toEqual(["Angular"]);
    expect(filterTechStacks(doc.techStacks, "angular").map((s) => s.name)).toEqual(["Angular"]);
  });
});

describe("filterCommunityProjects", () => {
  it("matches name and description case-insensitively", () => {
    expect(filterCommunityProjects(doc.communityProjects, "tracker").map((p) => p.name)).toEqual([
      "Friendly Tracker",
    ]);
    expect(
      filterCommunityProjects(doc.communityProjects, "documentation").map((p) => p.name),
    ).toEqual(["Transit Wiki"]);
    expect(filterCommunityProjects(doc.communityProjects, "WIKI").map((p) => p.name)).toEqual([
      "Transit Wiki",
    ]);
  });
});

// Fixed clock: 8 Oct 2026. Never rely on the real one.
const NOW = new Date(2026, 9, 8);

describe("formatPeriod", () => {
  it("renders a month-precision range, Present when the end is missing", () => {
    expect(formatPeriod("2024-01", "")).toBe("Jan 2024 - Present");
    expect(formatPeriod("2020-02", "2022-11")).toBe("Feb 2020 - Nov 2022");
  });

  it("returns empty for a missing or unparseable start", () => {
    expect(formatPeriod("", "2022-11")).toBe("");
    expect(formatPeriod("garbage", "")).toBe("");
  });

  it("leniently accepts a day-precision start", () => {
    expect(formatPeriod("2024-01-15", "")).toBe("Jan 2024 - Present");
  });
});

describe("formatProjectStart", () => {
  it("renders a month-precision start for a live project", () => {
    expect(formatProjectStart({ startDate: "2024-01-15", status: "beta" })).toBe(
      "Started Jan 2024",
    );
    expect(formatProjectStart({ startDate: "2023-05", status: "stable" })).toBe("Started May 2023");
  });

  it("is empty for a planned project, even with a date", () => {
    expect(formatProjectStart({ startDate: "2027-01", status: "planned" })).toBe("");
  });

  it("is empty when the start date is missing or unparseable", () => {
    expect(formatProjectStart({ startDate: "", status: "alpha" })).toBe("");
    expect(formatProjectStart({ startDate: "soon", status: "alpha" })).toBe("");
    expect(formatProjectStart({ status: "alpha" } as unknown as Project)).toBe("");
  });
});

describe("formatElapsed", () => {
  it("humanizes whole months, omitting zero months", () => {
    expect(formatElapsed("2026-08", "", NOW)).toBe("2 months");
    expect(formatElapsed("2026-09", "", NOW)).toBe("1 month");
    expect(formatElapsed("2026-10", "", NOW)).toBe("Less than a month");
    expect(formatElapsed("2024-01", "2025-04", NOW)).toBe("1 year 3 months");
    expect(formatElapsed("2024-01", "2025-01", NOW)).toBe("1 year");
    expect(formatElapsed("2024-01", "", NOW)).toBe("2 years 9 months");
  });

  it("is empty when the start is missing", () => {
    expect(formatElapsed("", "", NOW)).toBe("");
  });
});

describe("formatPersonPeriod", () => {
  it("composes the range and the elapsed tenure", () => {
    expect(formatPersonPeriod({ startDate: "2024-01", endDate: "" }, NOW)).toBe(
      "Jan 2024 - Present · 2 years 9 months",
    );
  });

  it("is empty when there is no period", () => {
    expect(formatPersonPeriod({ startDate: "", endDate: "" }, NOW)).toBe("");
  });
});

/** The SSR server (UTC), a Malaysian browser, and a rider in Tokyo, an hour ahead of Kuala Lumpur. */
const ZONES = [...SPEC_ZONES, "Asia/Tokyo"] as const;
/** `getTimezoneOffset()` on 1 October 2026 in each zone of the matrix. */
const OFFSET_MINUTES: Record<(typeof ZONES)[number], number> = {
  UTC: 0,
  "Asia/Kuala_Lumpur": -480,
  "Asia/Tokyo": -540,
};

/**
 * A tenure with no end month runs to the current month, and the month turns at 00:00 Kuala Lumpur
 * for everyone. Read with the runtime zone's calendar it turned at 08:00 on the UTC server and an
 * hour early for a rider in Tokyo.
 */
describe.each(ZONES)("formatElapsed across the Kuala Lumpur month turn in TZ=%s", (zone) => {
  beforeAll(() => {
    vi.stubEnv("TZ", zone);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  /** The first instant of November in Kuala Lumpur, and the last millisecond before it. */
  const NOVEMBER_BEGINS = new Date("2026-10-31T16:00:00.000Z");
  const LAST_OF_OCTOBER = new Date("2026-10-31T15:59:59.999Z");

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(OFFSET_MINUTES[zone]);
  });

  it("counts the new month from 00:00 Kuala Lumpur on the 1st", () => {
    expect(formatElapsed("2024-01", "", NOVEMBER_BEGINS)).toBe("2 years 10 months");
    expect(formatElapsed("2026-10", "", NOVEMBER_BEGINS)).toBe("1 month");
  });

  it("keeps the old month to the last millisecond before that", () => {
    expect(formatElapsed("2024-01", "", LAST_OF_OCTOBER)).toBe("2 years 9 months");
    expect(formatElapsed("2026-10", "", LAST_OF_OCTOBER)).toBe("Less than a month");
  });

  it("composes the same tenure after the month turn", () => {
    expect(formatPersonPeriod({ startDate: "2024-01", endDate: "" }, NOVEMBER_BEGINS)).toBe(
      "Jan 2024 - Present · 2 years 10 months",
    );
  });

  it("leaves a tenure with an end month alone", () => {
    expect(formatElapsed("2024-01", "2025-04", NOVEMBER_BEGINS)).toBe("1 year 3 months");
  });
});
