/** Spec fixtures for the station finder: units with the station each is at. */

import type { FaultAsset, UnitStatus } from "../app/features/station-faults/data/fault.queries";
import type {
  FinderBoardQueryData,
  FinderStation,
  FinderUnit,
} from "../app/features/station-faults/station-index/station-finder.queries";
import { faultAsset, unitStatus } from "./fault-fixtures";

export const PASAR_SENI: FinderStation = { id: "7", displayName: "Pasar Seni" };
export const KL_SENTRAL: FinderStation = { id: "17", displayName: "KL Sentral" };
export const AMPANG: FinderStation = { id: "3", displayName: "Ampang" };

export function finderUnit(
  station: FinderStation,
  overrides: Partial<Omit<UnitStatus, "asset">> & { asset?: Partial<FaultAsset> } = {},
): FinderUnit {
  const { asset, ...rest } = overrides;
  return { ...unitStatus(rest), asset: { ...faultAsset(asset), station } };
}

export function finderBoard(
  units: FinderUnit[],
  rules: Partial<FinderBoardQueryData["assetRules"]> = {},
): FinderBoardQueryData {
  return { assetRules: { enabled: true, closedShownHours: 24, ...rules }, unitBoard: units };
}
