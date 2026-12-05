/**
 * The two reads of the station finder (`/station`), both anonymous and made in the browser only.
 * Field names are the backend's (`reporting/schema`, snapshot in `core/graphql/schema.graphql`).
 */

import { gql } from "../../../core/graphql/gql";
import { UNIT_STATUS_FIELDS, type UnitStatus } from "../data/fault.queries";

export interface FinderStation {
  id: string;
  displayName: string;
}

/** A unit on the finder: the board's own shape, plus the station its row links to. */
export type FinderUnit = UnitStatus & { asset: UnitStatus["asset"] & { station: FinderStation } };

export const FINDER_STATIONS_QUERY = gql`
  query FinderStations {
    stations {
      id
      displayName
    }
  }
`;

export interface FinderStationsQueryData {
  stations: FinderStation[];
}

/** Every lift and escalator, at every station, that is not plain "No current reports". */
export const FINDER_BOARD_QUERY = gql`
  query FinderBoard {
    assetRules {
      enabled
      closedShownHours
    }
    unitBoard(problemsOnly: true) {
      ...UnitStatusFields
      asset {
        station {
          id
          displayName
        }
      }
    }
  }
  ${UNIT_STATUS_FIELDS}
`;

export interface FinderBoardQueryData {
  assetRules: { enabled: boolean; closedShownHours: number };
  unitBoard: FinderUnit[];
}
