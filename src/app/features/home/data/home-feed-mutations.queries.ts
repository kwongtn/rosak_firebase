/**
 * GraphQL mutations for the home feed's links — the inline submit and the three link vote
 * operations. Field names are copied verbatim from the deployed Strawberry schema. Split
 * out of the former monolithic `home.queries.ts`; the line-status report mutation lives
 * with the history module it belongs to (`home-history.queries.ts`).
 */

import { gql } from "../../../core/graphql/gql";
import type { VoteAcknowledgement } from "../../insiden/vote-button/vote-state.util";
import type { FeedLink } from "./home-feed-items";
import type { PassengerStatus } from "./home.queries";

/**
 * The inline submit. It selects the link's `id` and nothing else, because the box reads nothing else:
 * `link.id` is the duplicate indicator's anchor (and the vote it records), and the scalars beside it
 * are the whole acknowledgement. The new row is not drawn from this payload either: the box emits
 * "submitted" and the page calls `store.reloadAll()`, which re-reads the collapsed feed.
 *
 * It used to mirror `FEED_QUERY`'s node selection (five levels, edit tags and all) on the argument
 * that the payload's type is `FeedLink`. That type is a hand-written mirror, so the document, not the
 * schema, decides the shape; the tree cost 9.2 kB of query text on every submit (135 bytes of
 * document text now) for a value that was never read. A host that ever renders the payload must
 * select what it renders.
 */
export const SUBMIT_FEED_LINK_MUTATION = gql`
  mutation SubmitFeedLink($input: FeedLinkInput!) {
    submitFeedLink(input: $input) {
      ok
      isDuplicate
      duplicateOfId
      userVote
      link {
        id
      }
    }
  }
`;

/** `FeedLinkInput` — the home feed's inline submit box. Mirrors the backend input's
 *  optionality: every field past `url` may be omitted. */
interface FeedLinkInput {
  url: string;
  title?: string | null;
  /** "When did this happen". Backend `Maybe[datetime | None]`: OMIT or send `null` and the
   *  backend stamps the submission instant; send a value and it is stored verbatim and becomes
   *  the leading key of every feed ordering. There is deliberately NO update path here (the
   *  feed has no edit — a repeat submission of the same canonical URL returns the existing
   *  row untouched), so unlike `SocialMediaLinkInput.occurredAt` there is no "reset to
   *  submitted" state to express. Naive local wall time: build the value with
   *  `occurredAtInputToIso` (features/insiden/data/link-occurred-at.util.ts), never
   *  `new Date(...).toISOString()`, which would convert to UTC and shift it 8 hours. */
  occurredAt?: string | null;
  lineIds?: string[];
  stationIds?: string[];
  status?: PassengerStatus | null;
  delayMinutes?: number | null;
  notes?: string | null;
}

export interface SubmitFeedLinkVars {
  input: FeedLinkInput;
}

export interface SubmitFeedLinkData {
  submitFeedLink: {
    ok: boolean;
    /** Only the id is selected (see the document), so only the id is typed. */
    link: Pick<FeedLink, "id">;
    isDuplicate: boolean;
    duplicateOfId: number | null;
    userVote: number;
  };
}

/* ---------------------------------------------------------------------- *
 * Link vote mutations. 🔴 They acknowledge with the vote state the write
 * produced — `userVote` / `voteScore` / `upvotes` / `downvotes` — and NOT with a
 * bare `ok`. A client given only `ok` has to project the new score itself, and
 * that projection then races its own echo (the host writes the value back down
 * as `userVote`, which re-seeds the control) plus any other voter, so the score
 * visibly snaps back to a pre-click number. Repainting from this response makes
 * the mutation the single source of truth — see `voteStateFromAcknowledgement`.
 * ---------------------------------------------------------------------- */

export const UPVOTE_SOCIAL_MEDIA_LINK_MUTATION = gql`
  mutation UpvoteSocialMediaLink($id: ID!) {
    upvoteSocialMediaLink(socialMediaLinkId: $id) {
      ok
      userVote
      voteScore
      upvotes
      downvotes
    }
  }
`;

export const DOWNVOTE_SOCIAL_MEDIA_LINK_MUTATION = gql`
  mutation DownvoteSocialMediaLink($id: ID!) {
    downvoteSocialMediaLink(socialMediaLinkId: $id) {
      ok
      userVote
      voteScore
      upvotes
      downvotes
    }
  }
`;

export const REMOVE_SOCIAL_MEDIA_LINK_VOTE_MUTATION = gql`
  mutation RemoveSocialMediaLinkVote($id: ID!) {
    removeSocialMediaLinkVote(socialMediaLinkId: $id) {
      ok
      userVote
      voteScore
      upvotes
      downvotes
    }
  }
`;

export interface SocialMediaLinkVoteVars {
  id: string;
}

/** The `VoteMutationPayload` the three link vote mutations return — the same type
 * the incident and chronology vote mutations acknowledge with. */
export interface SocialMediaLinkVotePayload extends VoteAcknowledgement {
  ok: boolean;
}

export interface SocialMediaLinkVoteData {
  upvoteSocialMediaLink?: SocialMediaLinkVotePayload;
  downvoteSocialMediaLink?: SocialMediaLinkVotePayload;
  removeSocialMediaLinkVote?: SocialMediaLinkVotePayload;
}
