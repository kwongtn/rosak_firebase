import { gql } from "../../../core/graphql/gql";
import {
  IncidentSeverity,
  LineStatus,
  SpottingType,
  SpottingVehicleStatus,
  VehicleStatus,
  WheelStatus,
} from "../../../core/graphql/types";
import type { AssetSource } from "../../station-faults/data/fault.queries";

/* ---------------------------------------------------------------------- *
 * lines — line tabs / redirect target for bare /spotting
 * See archive/frontend-map/spotting.md § Data & API Contracts, "lines (query)".
 * ---------------------------------------------------------------------- */

export const LINES_QUERY = gql`
  query Lines {
    lines {
      id
      code
      displayName
      status
    }
  }
`;

export interface LinesQueryData {
  lines: Line[];
}

export interface Line {
  id: string;
  code: string;
  displayName: string;
  status: LineStatus;
}

/* ---------------------------------------------------------------------- *
 * vehicleTypes — per-line fleet table.
 * `DISTINCT: true` is required: the `vehicleTypes(filters: {lineId})` resolver joins through
 * vehicle↔line rows, so without it the same VehicleType comes back once per join match (up to
 * one row per vehicle on that line). Confirmed directly against the live backend — a docs pass
 * had previously (incorrectly) flagged this field as dead/unrecognized; it is real and load-
 * bearing.
 * ---------------------------------------------------------------------- */

export const VEHICLE_TYPES_QUERY = gql`
  query VehicleTypesByLine($lineId: ID!) {
    vehicleTypes(filters: { lineId: $lineId, DISTINCT: true }) {
      id
      internalName
      displayName
      vehicleStatusInServiceCount
      vehicleStatusNotSpottedCount
      vehicleStatusOutOfServiceCount
      vehicleStatusDecommissionedCount
      vehicleStatusMarriedCount
      vehicleStatusTestingCount
      vehicleStatusUnknownCount
      vehicleTotalCount
      vehicles {
        id
        identificationNo
        status
        nickname
        lastSpottingDate
        lastSpottedAt
        inServiceSince
        spottingCount
        notes
        incidentCount
        wheelStatus
      }
    }
  }
`;

export interface VehicleTypesQueryVars {
  lineId: string;
}

export interface VehicleTypesQueryData {
  vehicleTypes: VehicleType[];
}

export interface VehicleType {
  id: string;
  internalName: string;
  displayName: string;
  vehicleStatusInServiceCount: number;
  vehicleStatusNotSpottedCount: number;
  vehicleStatusOutOfServiceCount: number;
  vehicleStatusDecommissionedCount: number;
  vehicleStatusMarriedCount: number;
  vehicleStatusTestingCount: number;
  vehicleStatusUnknownCount: number;
  vehicleTotalCount: number;
  vehicles: VehicleRow[];
}

export interface VehicleRow {
  id: string;
  identificationNo: string;
  status: VehicleStatus;
  nickname: string | null;
  lastSpottingDate: string | null;
  /** Creation time of the latest spotting; orders vehicles sharing a `lastSpottingDate`. */
  lastSpottedAt: string | null;
  inServiceSince: string | null;
  spottingCount: number;
  notes: string | null;
  incidentCount: number;
  wheelStatus: WheelStatus | null;
}

/* ---------------------------------------------------------------------- *
 * vehicle — one vehicle's header + status-board fields, for /spotting/:lineId/vehicle/:vehicleId.
 * The page used to download the whole line roster (VEHICLE_TYPES_QUERY, ~37 KB for line 4) and
 * `.find()` one row; this asks for just that vehicle (~1 KB). `lastSpottedAt` is left out because
 * only the roster's sort order reads it.
 * ---------------------------------------------------------------------- */

export const VEHICLE_HEADER_QUERY = gql`
  query VehicleHeader($vehicleId: ID!) {
    vehicles(filters: { id: $vehicleId }) {
      id
      identificationNo
      status
      nickname
      lastSpottingDate
      inServiceSince
      spottingCount
      notes
      incidentCount
      wheelStatus
    }
  }
`;

export interface VehicleHeaderQueryVars {
  vehicleId: string;
}

export type VehicleHeader = Omit<VehicleRow, "lastSpottedAt">;

export interface VehicleHeaderQueryData {
  vehicles: VehicleHeader[];
}

/* ---------------------------------------------------------------------- *
 * GetLinesAndVehicles — lightweight, unfiltered lines+vehicles for the
 * report-form's line/vehicle dropdowns (no status counts, no history).
 * ---------------------------------------------------------------------- */

export const LINES_AND_VEHICLES_QUERY = gql`
  query LinesAndVehicles {
    lines {
      id
      code
      displayName
      vehicleTypes {
        id
        internalName
        displayName
        vehicles {
          id
          identificationNo
          status
        }
      }
    }
  }
`;

export interface LinesAndVehiclesQueryData {
  lines: Array<{
    id: string;
    code: string;
    displayName: string;
    vehicleTypes: Array<{
      id: string;
      internalName: string;
      displayName: string;
      vehicles: Array<{ id: string; identificationNo: string; status: VehicleStatus }>;
    }>;
  }>;
}

/* ---------------------------------------------------------------------- *
 * stationLines — per-line station dropdowns for BETWEEN_STATIONS/AT_STATION.
 * These are `StationLine` ids, which `addEvent` maps to stations. A mutation that takes station
 * ids needs another read (home's `LINE_STATUS_STATIONS_QUERY`).
 * ---------------------------------------------------------------------- */

export const STATION_LINES_QUERY = gql`
  query StationLinesByLine($lineId: ID!) {
    stationLines(filters: { line: { id: $lineId } }) {
      id
      displayName
    }
  }
`;

export interface StationLinesQueryVars {
  lineId: string;
}

export interface StationLinesQueryData {
  stationLines: StationLine[];
}

interface StationLine {
  id: string;
  displayName: string;
}

/* ---------------------------------------------------------------------- *
 * events — paginated per-vehicle spotting history.
 * No `location { ... }` selection on purpose: no template renders it, and the backend only shows an
 * anonymous report's position to its reporter and admins, so this list never needs to ask for it.
 * ---------------------------------------------------------------------- */

export const VEHICLE_EVENTS_QUERY = gql`
  query VehicleEvents($vehicleId: ID!, $limit: Int!, $offset: Int!) {
    events(
      filters: { vehicle: { id: $vehicleId } }
      order: { spottingDate: DESC }
      pagination: { limit: $limit, offset: $offset }
    ) {
      id
      spottingDate
      status
      type
      notes
      runNumber
      mediaCount
      isMine
      wheelStatus
      originStation {
        id
        displayName
      }
      destinationStation {
        id
        displayName
      }
    }
  }
`;

export interface VehicleEventsQueryVars {
  vehicleId: string;
  limit: number;
  offset: number;
}

export interface VehicleEventsQueryData {
  events: SpottingEvent[];
}

export interface SpottingEvent {
  id: string;
  spottingDate: string;
  status: SpottingVehicleStatus;
  type: SpottingType;
  notes: string | null;
  runNumber: string | null;
  mediaCount: number;
  isMine: boolean;
  wheelStatus: WheelStatus | null;
  originStation: { id: string; displayName: string } | null;
  destinationStation: { id: string; displayName: string } | null;
}

/* ---------------------------------------------------------------------- *
 * vehicle spottings — raw per-event date+type, for the vehicle-detail activity heatmap.
 *
 * Deliberately NOT using `Line.vehicleSpottingTrends` here: that field groups by *both*
 * event type and vehicle across an entire line with `free_range` (no date bound), which the
 * backend computes as a zero-filled cross-product of (days since the line's first-ever event) ×
 * (5 types) × (every vehicle on the line) — confirmed directly against the live backend that this
 * hangs/times out (20s+, no response) for a real line. A single vehicle's own `spottings` list is
 * small (bounded by that vehicle's own spottingCount) and cheap to bucket by day client-side —
 * verified against the live backend at ~0.2s — so the heatmap's per-day/per-type counts are
 * computed here instead of asked of the backend.
 * ---------------------------------------------------------------------- */

export const VEHICLE_SPOTTING_HISTORY_QUERY = gql`
  query VehicleSpottingHistory($vehicleId: ID!) {
    vehicles(filters: { id: $vehicleId }) {
      spottings {
        spottingDate
        type
      }
    }
  }
`;

export interface VehicleSpottingHistoryQueryVars {
  vehicleId: string;
}

export interface VehicleSpottingHistoryQueryData {
  vehicles: Array<{ spottings: Array<{ spottingDate: string; type: SpottingType }> }>;
}

/* ---------------------------------------------------------------------- *
 * vehicleIncidents — per-vehicle incident timeline.
 * ---------------------------------------------------------------------- */

export const VEHICLE_INCIDENTS_QUERY = gql`
  query VehicleIncidentsByVehicle($vehicleId: ID!) {
    vehicleIncidents(filters: { vehicle: { id: $vehicleId } }) {
      order
      date
      severity
      title
      brief
      isLast
    }
  }
`;

export interface VehicleIncidentsQueryVars {
  vehicleId: string;
}

export interface VehicleIncidentsQueryData {
  vehicleIncidents: VehicleIncident[];
}

export interface VehicleIncident {
  order: number;
  date: string;
  severity: IncidentSeverity;
  title: string;
  brief: string | null;
  isLast: boolean;
}

/* ---------------------------------------------------------------------- *
 * Line.vehicleSpottingTrends — per-vehicle, per-day spotting counts across a whole line, for the
 * /spotting/:lineId/details vehicle × date grid.
 *
 * Always pass an explicit, bounded `start`/`end` (a month or so) — confirmed directly against
 * the live backend that a *bounded* range resolves quickly (well under a second), unlike the
 * `freeRange: true`/no-date-bound shape flagged elsewhere in this file, which computes a
 * zero-filled cross-product of every day since the line's first-ever event and genuinely hangs.
 * `addZero: false` returns only the (vehicle, day) pairs that actually have spottings: the grid
 * reads a missing key as 0 (`spottingCountFor`), so zero rows are pure payload — a real line-4
 * window was ~10.7k rows / ~690 KB zero-filled against ~230 rows / ~15 KB without.
 * ---------------------------------------------------------------------- */

export const LINE_SPOTTING_GRID_QUERY = gql`
  query LineSpottingGrid($lineId: ID!, $start: Date!, $end: Date!) {
    lines(filters: { id: $lineId }) {
      id
      vehicleSpottingTrends(
        start: $start
        end: $end
        dateGroup: DAY
        typeGroup: false
        freeRange: false
        addZero: false
      ) {
        dateKey
        count
        vehicle {
          id
        }
      }
    }
  }
`;

export interface LineSpottingGridQueryVars {
  lineId: string;
  start: string;
  end: string;
}

export interface LineSpottingGridQueryData {
  lines: Array<{
    id: string;
    vehicleSpottingTrends: Array<{ dateKey: string; count: number; vehicle: { id: string } }>;
  }>;
}

/** Same field, yearly-bucketed and *not* zero-filled, over a wide (multi-year) span, for the
 * earliest year that has data: the grid's month navigation stops its back buttons at January of
 * that year rather than paging endlessly into empty months. YEAR is the coarsest grouping, and the
 * field always groups by vehicle too, so it is one row per vehicle per year: 477 rows / 10.8 KB
 * for line 4's full history, against 3,512 rows / 85 KB monthly. */
export const LINE_SPOTTING_BOUNDS_QUERY = gql`
  query LineSpottingBounds($lineId: ID!, $start: Date!, $end: Date!) {
    lines(filters: { id: $lineId }) {
      id
      vehicleSpottingTrends(
        start: $start
        end: $end
        dateGroup: YEAR
        typeGroup: false
        freeRange: false
        addZero: false
      ) {
        dateKey
      }
    }
  }
`;

export interface LineSpottingBoundsQueryVars {
  lineId: string;
  start: string;
  end: string;
}

export interface LineSpottingBoundsQueryData {
  lines: Array<{ id: string; vehicleSpottingTrends: Array<{ dateKey: string }> }>;
}

/* ---------------------------------------------------------------------- *
 * Line.stations[].assets — station-level infrastructure (lifts, escalators…), for the
 * /spotting/:lineId/details "Station Assets" section. Labels only: never select `status` (the
 * team-set field nobody keeps up to date; riders' reports live on the station page) or
 * `Asset.stations` (it fails at runtime: the model's FK is singular, the schema field is a list).
 * ---------------------------------------------------------------------- */

export const LINE_STATION_ASSETS_QUERY = gql`
  query LineStationAssets($lineId: ID!) {
    lines(filters: { id: $lineId }) {
      id
      stations {
        id
        displayName
        assets {
          id
          assetType
          officialid
          shortDescription
          source
        }
      }
    }
  }
`;

export interface LineStationAssetsQueryVars {
  lineId: string;
}

export type AssetType = "ESCALATOR" | "LIFT";

/** A station asset's kind in plain words, for the line page's assets section. */
export const ASSET_TYPE_LABEL: Record<AssetType, string> = {
  LIFT: "Lift",
  ESCALATOR: "Escalator",
};

interface StationAsset {
  id: string;
  assetType: AssetType;
  officialid: string | null;
  shortDescription: string | null;
  /** Where the details came from: OpenStreetMap is credited where its units show. */
  source: AssetSource;
}

export interface LineStationAssetsQueryData {
  lines: Array<{
    id: string;
    stations: Array<{ id: string; displayName: string; assets: StationAsset[] }>;
  }>;
}

/* ---------------------------------------------------------------------- *
 * addEvent — submit a new spotting report.
 * Always send `notes` (even "") — the backend's wheel_status save condition
 * checks input.notes's unset-ness, not wheel_status's (see Known Quirks in
 * spotting.md); this is a backend bug we work around, not something we can
 * fix from the frontend.
 * ---------------------------------------------------------------------- */

export const ADD_SPOTTING_EVENT_MUTATION = gql`
  mutation AddSpottingEntry($data: EventInput!) {
    addEvent(input: $data) {
      id
    }
  }
`;

/** Only what a LOCATION report needs. The backend also accepts altitude, altitudeAccuracy, speed and
 * heading (all optional); they stay unset because nothing reads them. */
interface WebLocationInput {
  accuracy?: number;
  latitude?: number;
  longitude?: number;
}

interface AddSpottingEventInput {
  spottingDate: string;
  vehicle: string;
  notes: string;
  runNumber?: string | null;
  status: string;
  type: SpottingType;
  wheelStatus?: WheelStatus | null;
  originStation?: string | null;
  destinationStation?: string | null;
  location?: WebLocationInput | null;
  isAnonymous: boolean;
}

export interface AddSpottingEventVars {
  data: AddSpottingEventInput;
}

export interface AddSpottingEventData {
  addEvent: { id: string };
}
