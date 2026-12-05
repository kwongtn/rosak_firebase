import type { AssetKind, FaultAsset, NewUnitInput, StationLevel } from "./fault.queries";

/** The "Not sure" choice in every group; it clears the group's other choices. */
export const NOT_SURE = "NOT_SURE";
/** The "Other" choice that opens a short box (platform number, entrance letter). */
export const OTHER = "OTHER";

/** What the rider has chosen on "Not in this list", as the controls hold it. */
export interface AddUnitForm {
  kind: AssetKind | null;
  /** Station levels, or `[NOT_SURE]`. */
  levels: string[];
  /** The class's problem code; needed when the class has more than one (escalators). */
  problem: string | null;
  /** A line id, `NOT_SURE`, or null (not asked or not answered). */
  lineId: string | null;
  /** Platform numbers, `OTHER` and/or `NOT_SURE`. */
  platforms: string[];
  platformOther: string;
  /** An entrance letter, `OTHER`, `NOT_SURE` or null. */
  entrance: string | null;
  entranceOther: string;
  /** Escalators only. `NOT_SURE` and null (not answered) send nothing. */
  goingUp: boolean | typeof NOT_SURE | null;
  insideGates: boolean | typeof NOT_SURE | null;
  floorLabels: string;
  locationHint: string;
  /** The number on a plate or sticker, as the rider copied it ("Only moderators see this"). */
  labelSeen: string;
}

export type AddUnitField =
  | "kind"
  | "levels"
  | "problem"
  | "platforms"
  | "entrance"
  | "floorLabels"
  | "locationHint"
  | "labelSeen";

export interface AddUnitCheck {
  /** Null while any error stands. */
  input: NewUnitInput | null;
  /** The problem code to send with it, if the rider chose one. */
  problem: string | null;
  /** The plate number to send beside the unit (`labelSeen`), trimmed; null when none. */
  labelSeen: string | null;
  errors: Partial<Record<AddUnitField, string>>;
}

// The model's validators (`asset` app): keep in step with them.
const PLATFORM = /^[1-9][0-9]?[A-Z]?$/;
const MAX_PLATFORMS = 8;
const FLOOR_LABEL = /^[A-Z0-9]{1,3}$/;
const MAX_FLOOR_LABELS = 6;
const ENTRANCE = /^[A-Z]$/;
/** `location_hint` and `label_seen` (the backend's TEXT_MAX_LENGTH). */
const MAX_TEXT = 120;

export function emptyAddUnit(): AddUnitForm {
  return {
    kind: null,
    levels: [],
    problem: null,
    lineId: null,
    platforms: [],
    platformOther: "",
    entrance: null,
    entranceOther: "",
    goingUp: null,
    insideGates: null,
    floorLabels: "",
    locationHint: "",
    labelSeen: "",
  };
}

const tooLong = (text: string): string | null =>
  text.length > MAX_TEXT ? `Use at most ${MAX_TEXT} characters (${text.length} now).` : null;

/** The plate number box (add-unit form and a listed unit's report): trimmed, at most 120. */
export function checkLabelSeen(text: string): { value: string | null; error: string | null } {
  const value = text.trim();
  const error = tooLong(value);
  return { value: error || !value ? null : value, error };
}

/** The platforms and entrance letters already listed at the station (spec 6.3), each once, in
 *  reading order ("1A", "2", "10"). The form offers these, plus "Other" and "Not sure". */
export function listedPlaces(assets: ReadonlyArray<Pick<FaultAsset, "platforms" | "entrance">>): {
  platforms: string[];
  entrances: string[];
} {
  const order = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });
  return {
    platforms: [...new Set(assets.flatMap((asset) => asset.platforms))].sort(order),
    entrances: [...new Set(assets.map((asset) => asset.entrance).filter(Boolean))].sort(order),
  };
}

/** Ticks or unticks one checkbox of a group; "Not sure" and the other choices exclude each other. */
export function toggleChoice(selected: readonly string[], value: string, on: boolean): string[] {
  if (!on) return selected.filter((choice) => choice !== value);
  if (value === NOT_SURE) return [NOT_SURE];
  const rest = selected.filter((choice) => choice !== NOT_SURE && choice !== value);
  return [...rest, value];
}

/** "g, l1  B2" → ["G", "L1", "B2"]. */
function tokens(text: string): string[] {
  return text
    .toUpperCase()
    .split(/[\s,]+/)
    .filter((token) => token.length > 0);
}

/**
 * Checks the add-unit form the way the backend model will, and builds the `NewUnitInput`. Every
 * "Not sure" and unanswered optional group is left out of the input; a lift never sends a direction.
 */
export function checkAddUnit(
  form: AddUnitForm,
  context: { stationId: string; problemCount: number },
): AddUnitCheck {
  const errors: AddUnitCheck["errors"] = {};

  if (!form.kind) errors.kind = "Choose lift or escalator.";
  if (form.levels.length === 0) errors.levels = "Choose the floors it connects, or Not sure.";
  if (form.kind && context.problemCount > 1 && !form.problem) {
    errors.problem = "Choose what is wrong with it.";
  }

  const platforms = form.platforms.filter((p) => p !== OTHER && p !== NOT_SURE);
  if (form.platforms.includes(OTHER)) {
    const typed = tokens(form.platformOther);
    if (typed.length === 0 || typed.some((p) => !PLATFORM.test(p))) {
      errors.platforms = "Type a platform number, such as 2 or 2A.";
    }
    platforms.push(...typed);
  }
  const uniquePlatforms = [...new Set(platforms)];
  if (!errors.platforms && uniquePlatforms.length > MAX_PLATFORMS) {
    errors.platforms = `Choose at most ${MAX_PLATFORMS} platforms.`;
  }

  let entrance: string | null = null;
  if (form.entrance === OTHER) {
    entrance = form.entranceOther.trim().toUpperCase();
    if (!ENTRANCE.test(entrance)) errors.entrance = "Type one entrance letter, such as C.";
  } else if (form.entrance && form.entrance !== NOT_SURE) {
    entrance = form.entrance;
  }

  const floorLabels = tokens(form.floorLabels);
  if (floorLabels.some((label) => !FLOOR_LABEL.test(label))) {
    errors.floorLabels = "Each floor label is 1 to 3 letters or numbers, such as G or L1.";
  } else if (floorLabels.length > MAX_FLOOR_LABELS) {
    errors.floorLabels = `Type at most ${MAX_FLOOR_LABELS} floor labels.`;
  }

  const locationHint = form.locationHint.trim();
  const hintError = tooLong(locationHint);
  if (hintError) errors.locationHint = hintError;

  const plate = checkLabelSeen(form.labelSeen);
  if (plate.error) errors.labelSeen = plate.error;

  const problem = form.problem;
  const labelSeen = plate.value;
  if (Object.keys(errors).length > 0 || !form.kind) {
    return { input: null, problem, labelSeen, errors };
  }

  const input: NewUnitInput = {
    stationId: context.stationId,
    kind: form.kind,
    levels: form.levels.filter((level): level is StationLevel => level !== NOT_SURE),
  };
  if (form.lineId && form.lineId !== NOT_SURE) input.lineId = form.lineId;
  if (uniquePlatforms.length > 0) input.platforms = uniquePlatforms;
  if (entrance) input.entrance = entrance;
  if (form.kind === "ESCALATOR" && typeof form.goingUp === "boolean") input.goingUp = form.goingUp;
  if (typeof form.insideGates === "boolean") input.insideGates = form.insideGates;
  if (floorLabels.length > 0) input.floorLabels = floorLabels;
  if (locationHint) input.locationHint = locationHint;
  return { input, problem, labelSeen, errors };
}
