import { gql } from "../../../core/graphql/gql";

/* ---------------------------------------------------------------------- *
 * requestVerificationCode — mints a short-lived 6-digit code the user reads
 * off this panel and sends to the Telegram bot (`/verify <code>`) to link
 * their account, ported from the old app's `verification-code-card`. No
 * variables; auth is carried entirely via the `firebase-auth-key` header.
 *
 * The backend sets the real limits: the bot refuses a code older than 5
 * minutes, an account has one live code (a new request replaces it),
 * `/verify` attempts are limited, and it works in a private chat only. The
 * 60s countdown shown here is a client-side display convention inherited
 * from the old app, not that expiry, so nothing here coordinates with the
 * server about timing.
 * ---------------------------------------------------------------------- */

export const REQUEST_VERIFICATION_CODE_MUTATION = gql`
  mutation RequestVerificationCode {
    requestVerificationCode {
      code
    }
  }
`;

export interface RequestVerificationCodeData {
  requestVerificationCode: {
    code: number;
  };
}
