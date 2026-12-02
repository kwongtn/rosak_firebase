import {
  Component,
  ErrorHandler,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import { Title } from "@angular/platform-browser";
import { GraphQLClient, GraphQLRequestError } from "../../core/graphql/graphql-client";
import { resolveAdSlot } from "../../core/ads/ads.config";
import { AuthService } from "../../core/auth/auth.service";
import { HlmSkeleton } from "../../ui/skeleton/skeleton";
import {
  RetryBannerComponent,
  RetryableResource,
} from "../../ui/retry-banner/retry-banner.component";
import { AdSlotComponent } from "../../ui/ad-slot/ad-slot.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { UserCardComponent } from "./user-card/user-card.component";
import { FleetProgressComponent } from "./fleet-progress/fleet-progress.component";
import { ProfileAlertsComponent } from "./alerts/profile-alerts.component";
import { SpottingActivityHeatmap } from "../../domain-ui/spotting-activity-heatmap/spotting-activity-heatmap";
import { MySpottingsComponent } from "./my-spottings/my-spottings.component";
import { MyLinksComponent } from "./my-links/my-links.component";
import {
  GET_USER_DATA_QUERY,
  GET_PUBLIC_USER_QUERY,
  GetUserDataData,
  GetUserDataVars,
  GetPublicUserData,
  GetPublicUserVars,
  UserData,
} from "./data/profile.queries";

/**
 * /profile/:id — a user's profile, keyed by their Firebase uid. The owner (`:id` is the signed-in
 * uid) reads `user`, and their two lists (history, submitted links) fetch themselves beside that
 * read, so the page does not hold them back. A visitor reads `publicUser(id)`, and the history
 * is paged in only when the owner opted in to sharing it (`spottingDataPublic`).
 */
@Component({
  selector: "app-profile",
  imports: [
    HlmSkeleton,
    RetryBannerComponent,
    AdSlotComponent,
    AppNavComponent,
    AppFooterComponent,
    UserCardComponent,
    FleetProgressComponent,
    ProfileAlertsComponent,
    SpottingActivityHeatmap,
    MySpottingsComponent,
    MyLinksComponent,
  ],
  template: `
    <app-nav />
    <div class="mx-auto flex min-h-screen w-full flex-col gap-6 p-4 sm:p-6 lg:w-[90%]">
      <main class="flex flex-1 flex-col gap-6">
        @if (!isAuthReady()) {
          <div class="flex flex-col gap-3">
            <div hlmSkeleton class="h-24 w-full"></div>
            <div hlmSkeleton class="h-72 w-full"></div>
          </div>
        } @else if (isOwnProfile()) {
          @if (_isError()) {
            <app-retry-banner [resource]="retryResource" message="Couldn't load this profile." />
          } @else if (_isLoading()) {
            <div class="flex flex-col gap-3">
              <div hlmSkeleton class="h-24 w-full"></div>
              <div hlmSkeleton class="h-72 w-full"></div>
            </div>
          } @else if (_user(); as user) {
            <app-profile-user-card
              [user]="user"
              [votesCast]="_votesCast()"
              (nicknameSaved)="onNicknameSaved($event)"
              (privacySaved)="onPrivacySaved($event)"
            />
            <spotting-activity-heatmap
              [data]="user.spottingTrends"
              [totalAllTime]="user.spottingsCount"
            />
            <!-- Own profile only, and it loads itself: the whole spotted-vehicle list is slow, so
                 this page's first read does not wait for it. A public profile has one vehicle. -->
            <app-fleet-progress />
            <!-- Own profile only: this browser's line alerts. Absent in a build without a VAPID key. -->
            <app-profile-alerts />

            <!-- Density cap: see profileBetweenCardsSlotId — footerEnd + this = 2 (max). -->
            <app-ad-slot
              [slotId]="profileBetweenCardsSlotId"
              [minHeightPx]="250"
              [label]="'Advertisement'"
            />
          } @else {
            <p class="text-destructive text-sm">
              Couldn't load your profile. Please try again shortly.
            </p>
          }

          <!-- Outside the profile read's states: neither list needs it, so both start with it
               instead of after it, and a failed read and its retry leave them mounted. -->
          <app-my-spottings [isOwnProfile]="true" [profileId]="id()" />
          <app-my-links [isOwnProfile]="true" />
        } @else {
          @if (_isError()) {
            <app-retry-banner [resource]="retryResource" message="Couldn't load this profile." />
          } @else if (_isLoading()) {
            <div class="flex flex-col gap-3">
              <div hlmSkeleton class="h-24 w-full"></div>
              <div hlmSkeleton class="h-72 w-full"></div>
            </div>
          } @else if (_user(); as user) {
            <app-profile-user-card [user]="user" [isOwnProfile]="false" />
            <spotting-activity-heatmap
              [data]="user.spottingTrends"
              [totalAllTime]="user.spottingsCount"
            />

            <!-- Density cap: see profileBetweenCardsSlotId — footerEnd + this = 2 (max). -->
            <app-ad-slot
              [slotId]="profileBetweenCardsSlotId"
              [minHeightPx]="250"
              [label]="'Advertisement'"
            />

            <app-my-spottings
              [isOwnProfile]="false"
              [profileId]="id()"
              [historyPublic]="user.spottingDataPublic"
            />
          } @else {
            <p class="text-destructive text-sm">User not found or profile unavailable.</p>
          }
        }
      </main>

      <div class="grid gap-3 sm:grid-cols-2">
        <app-ad-slot [slotId]="footerEndSlotId" [minHeightPx]="250" [label]="'Advertisement'" />
        <app-ad-slot
          [slotId]="footerEndRightSlotId"
          [minHeightPx]="250"
          [label]="'Advertisement'"
        />
      </div>

      <app-footer />
    </div>
  `,
})
export class ProfilePage {
  readonly id = input.required<string>();

  private readonly graphql = inject(GraphQLClient);
  private readonly errorHandler = inject(ErrorHandler);
  private readonly title = inject(Title);
  protected readonly auth = inject(AuthService);

  protected readonly footerEndSlotId = resolveAdSlot("footerEnd");
  protected readonly footerEndRightSlotId = resolveAdSlot("footerEndRight");

  // Density cap: footerEnd + this between-cards unit = 2, the per-page maximum.
  protected readonly profileBetweenCardsSlotId = resolveAdSlot("profileBetweenCards");

  protected readonly isAuthReady = signal(false);
  protected readonly isOwnProfile = computed(() => this.auth.user()?.uid === this.id());

  protected readonly _isLoading = signal(true);
  protected readonly _user = signal<UserData | undefined>(undefined);
  /** The owner's total votes cast, read with the profile; `null` on a public profile. */
  protected readonly _votesCast = signal<number | null>(null);
  protected readonly _isError = signal(false);

  /** Banner adapter: a manual retry re-runs the load for whatever the page is showing now. */
  protected readonly retryResource: RetryableResource = {
    retryCountdownSec: () => null,
    retryNow: () => void this.load(this.id(), this.isOwnProfile()),
  };

  /** Bumped by every `load()`. A response whose number is no longer current belongs to a profile
   * (or a session) the page has since moved on from, and must not overwrite what is showing. */
  private _loadSeq = 0;

  constructor() {
    this.auth.whenReady.then(() => this.isAuthReady.set(true));

    effect(() => {
      if (!this.isAuthReady()) {
        return;
      }
      // The dependencies are read HERE, not inside `load()`: it runs untracked and reads neither
      // after its first `await`. /profile/A -> /profile/B keeps this instance mounted
      // (`withComponentInputBinding` only updates `id`), so this effect is what notices.
      // `auth.user()` is tracked too: a login, logout or account switch re-loads.
      const id = this.id();
      const isOwn = this.auth.user()?.uid === id;
      untracked(() => void this.load(id, isOwn));
    });

    // Names the tab, history and bookmarks after the spotter once their profile has loaded. A
    // profile with no nickname keeps the route's title. While another profile loads, `_user` still
    // holds the previous one, so `_isLoading` gates this too, and the cleanup puts the route title
    // back whenever the profile it named is gone.
    effect((onCleanup) => {
      const nickname = this._user()?.nickname?.trim();
      if (!nickname || this._isLoading()) {
        return;
      }
      // Read each time, not copied from app.routes.ts: the title the router left for this route is
      // what goes back, so a renamed route title cannot leave a stale string behind.
      const routeTitle = this.title.getTitle();
      this.title.setTitle(`${nickname} | MLPTF`);
      onCleanup(() => this.title.setTitle(routeTitle));
    });
  }

  private async load(id: string, isOwn: boolean): Promise<void> {
    const seq = ++this._loadSeq;
    this._isLoading.set(true);
    this._isError.set(false);
    try {
      let user: UserData | undefined;
      let votesCast: number | null = null;

      // Neither read carries a history: <app-my-spottings> pages its own (the owner's from
      // GET_MY_EVENTS_QUERY, a visitor's from GET_PUBLIC_SPOTTINGS_QUERY), and the owner's list is
      // already on its way by now.
      if (isOwn) {
        const data = await this.graphql.request<GetUserDataData, GetUserDataVars>(
          GET_USER_DATA_QUERY,
          { typeGroup: true, freeRange: true },
        );
        user = data.user;
        votesCast = data.myVotesCast;
      } else {
        const data = await this.graphql.request<GetPublicUserData, GetPublicUserVars>(
          GET_PUBLIC_USER_QUERY,
          { id, typeGroup: true, freeRange: true },
        );
        user = data.publicUser ?? undefined;
      }
      if (seq === this._loadSeq) {
        this._user.set(user);
        this._votesCast.set(votesCast);
      }
    } catch (err) {
      if (seq === this._loadSeq) {
        this._user.set(undefined);
        this._votesCast.set(null);
        this._isError.set(true);
      }
      // A GraphQLRequestError is already toasted and reported by GraphQLClient. Anything else (a
      // transport failure, a bug in this method) is unexpected and must reach Sentry.
      if (!(err instanceof GraphQLRequestError)) {
        this.errorHandler.handleError(err);
      }
    } finally {
      if (seq === this._loadSeq) {
        this._isLoading.set(false);
      }
    }
  }

  protected onNicknameSaved(nickname: string): void {
    const current = this._user();
    if (current) {
      this._user.set({ ...current, nickname });
    }
  }

  protected onPrivacySaved(spottingDataPublic: boolean): void {
    const current = this._user();
    if (current) {
      this._user.set({ ...current, spottingDataPublic });
    }
  }
}
