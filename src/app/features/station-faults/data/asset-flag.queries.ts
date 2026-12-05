/**
 * The one read of `ASSET_FAULTS` (`injectAssetFaultsFlag`), in a file of its own so a page that
 * only needs the flag, the home page among them, does not load every equipment document.
 */

import { gql } from "../../../core/graphql/gql";

/** `ASSET_FAULTS` as the backend has it: public, read before a page shows anything about equipment. */
export const ASSET_FLAG_QUERY = gql`
  query AssetFlag {
    assetRules {
      enabled
    }
  }
`;

export interface AssetFlagQueryData {
  assetRules: { enabled: boolean };
}
