import { ErrorHandler, Injectable, inject } from "@angular/core";

import { AuthService } from "../../../core/auth/auth.service";
import { GraphQLClient, GraphQLRequestError } from "../../../core/graphql/graphql-client";
import { isRetryableSendFailure } from "../../../core/offline/report-outbox.service";
import { environment } from "../../../../environments/environment";
import {
  RETRACT_ASSET_ENTRY_MUTATION,
  type AssetReportResult,
  type FaultRules,
} from "../data/fault.queries";
import { FAULT_TEXT, errorText } from "../data/status-labels.util";
import {
  MODERATE_ENTRY_MUTATION,
  MODERATE_ISSUE_MUTATION,
  MODERATE_UNIT_MUTATION,
  type ModerateEntryInput,
  type ModerateIssueInput,
  type ModerateUnitInput,
} from "./moderation.queries";
import { MOD_TEXT } from "./moderation.util";

/** How long a write may take before it counts as not sent, as for a rider's. */
const SEND_TIMEOUT_MS = 20_000;

export interface ModerationAnswer {
  /** `changed`: read again. `refused`: a rule said why not. `lost`: this account may not moderate
   *  now, so its controls go. `failed`: no answer came, so it can be tried again. */
  status: "done" | "changed" | "refused" | "lost" | "failed";
  /** What to say: `done`'s are the caller's own words. */
  text: string;
  /** A dismissal's, for its Undo. */
  entryId: string | null;
  /** After a merge, the unit that is left. */
  assetId: string | null;
}

const answer = (
  status: ModerationAnswer["status"],
  text: string,
  result?: AssetReportResult,
): ModerationAnswer => ({
  status,
  text,
  entryId: result?.entryId ?? null,
  assetId: result?.assetId ?? null,
});

/**
 * The moderators' writes (B1 contract). Each resolves to what to say, or `null` when the account
 * that tapped was left before the answer: it is nobody else's to read. A refusal of the account is
 * the error `BLOCKED`, or for anyone who is no moderator "Moderators only." (`DISABLED` while
 * reporting is paused); a rule's refusal is a GraphQL error with a plain message.
 */
@Injectable({ providedIn: "root" })
export class ModerationService {
  private readonly auth = inject(AuthService);
  private readonly client = inject(GraphQLClient);
  private readonly errorHandler = inject(ErrorHandler);

  issue(input: ModerateIssueInput, done = ""): Promise<ModerationAnswer | null> {
    return this.send("moderateAssetIssue", MODERATE_ISSUE_MUTATION, { input }, done);
  }

  entry(input: ModerateEntryInput, done = ""): Promise<ModerationAnswer | null> {
    return this.send("moderateAssetEntry", MODERATE_ENTRY_MUTATION, { input }, done);
  }

  unit(input: ModerateUnitInput, done = ""): Promise<ModerationAnswer | null> {
    return this.send("moderateAssetUnit", MODERATE_UNIT_MUTATION, { input }, done);
  }

  /** A dismissal's Undo (`retractAssetEntry`). */
  undo(entryId: string, rules: FaultRules | null): Promise<ModerationAnswer | null> {
    return this.send("retractAssetEntry", RETRACT_ASSET_ENTRY_MUTATION, { entryId }, "", rules);
  }

  private async send(
    field: string,
    mutation: string,
    variables: Record<string, unknown>,
    done: string,
    rules: FaultRules | null = null,
  ): Promise<ModerationAnswer | null> {
    const uid = this.viewer();
    let result: AssetReportResult;
    try {
      const data = await this.client.request<Record<string, AssetReportResult>>(
        mutation,
        variables,
        undefined,
        { quiet: true, timeout: SEND_TIMEOUT_MS },
      );
      result = data[field];
    } catch (err) {
      return this.viewer() === uid ? this.thrown(err) : null;
    }
    if (this.viewer() !== uid) return null;
    const { error } = result;
    if (!error) return answer("done", done, result);
    if (error === "CHANGED") return answer("changed", FAULT_TEXT.changed);
    if (error === "DISABLED") return answer("lost", MOD_TEXT.notModerator);
    const words = errorText(error, {
      earlierAt: null,
      now: Date.now(),
      rules,
      contactAddress: environment.assetFaults.contactAddress,
    });
    return answer(error === "BLOCKED" ? "lost" : "refused", words);
  }

  private thrown(err: unknown): ModerationAnswer {
    if (err instanceof GraphQLRequestError) {
      // The client has sent it to Sentry.
      const message = err.errors[0]?.message ?? "";
      return message === "Moderators only."
        ? answer("lost", MOD_TEXT.notModerator)
        : answer("refused", message);
    }
    if (!isRetryableSendFailure(err)) this.errorHandler.handleError(err);
    return answer("failed", MOD_TEXT.notSent);
  }

  private viewer(): string | null {
    return this.auth.user()?.uid ?? null;
  }
}
