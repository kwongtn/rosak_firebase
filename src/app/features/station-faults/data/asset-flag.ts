import { ApplicationRef, computed, inject } from "@angular/core";

import { graphqlResource } from "../../../core/graphql/graphql-client";
import { ASSET_FLAG_QUERY, type AssetFlagQueryData } from "./fault.queries";

/**
 * Whether station pages show equipment: while `ASSET_FAULTS` is off they show nothing about it, to
 * anyone. Call in an injection context.
 *
 * `shown()` is `undefined` until the flag is known, so the cached server HTML never holds equipment
 * on a guess (a read that fails there stays unknown). A read that fails in the browser shows it, with
 * its own failure states, until a retry answers.
 */
export function injectAssetFaultsFlag() {
  const app = inject(ApplicationRef);
  const read = graphqlResource<AssetFlagQueryData>(() => ({ query: ASSET_FLAG_QUERY }));
  return {
    shown: computed(() => read.data()?.assetRules?.enabled ?? (read.hasError() ? true : undefined)),
    // Not before the app is first stable: until then the SSR transfer cache would answer again
    // with what the server read.
    reload: () => void app.whenStable().then(() => read.reload()),
  };
}
