import { DestroyRef, inject } from "@angular/core";
import { NavigationEnd, Router } from "@angular/router";
import { filter } from "rxjs";

/** Returns the URL path without query parameters or the fragment. */
export function urlPath(url: string): string {
  const fragmentIndex = url.indexOf("#");
  const withoutFragment = fragmentIndex === -1 ? url : url.slice(0, fragmentIndex);
  const queryIndex = withoutFragment.indexOf("?");
  return queryIndex === -1 ? withoutFragment : withoutFragment.slice(0, queryIndex);
}

/**
 * Silently revalidates a retained resource when its route becomes active again.
 *
 * The first NavigationEnd is the component's own creation, where its resources already fetch, so
 * it is deliberately ignored. A later event reloads only when the route is re-entered from
 * outside its pattern. Navigations that remain within the same pattern (including a changed
 * `lineId`, vehicle, or query) are left alone because the route inputs/resources handle those
 * changes themselves. Call this from an injection context and let `DestroyRef` own the
 * subscription lifetime.
 *
 * `isMyRoute` must match only THIS instance's URLs. A retained page keeps its router subscription
 * while it is detached, so a pattern that accepts every page of its kind would call `reload` on all
 * of them whenever any one is shown. A hidden page's own resources only queue it until the page is
 * attached again, but a read that outlives the view (a root store's) would act at once. The
 * predicate may read the instance's route inputs (see the `*RouteOf` factories in
 * `features/spotting/data/spotting-route-patterns.ts`). Both paths of an event are judged against
 * the inputs as they stand at that event, and the router applies a reused page's new inputs just
 * AFTER `NavigationEnd`. So on the event that moves a page to another line, the previous path still
 * reads as the page's own and the move is not a return.
 */
export function revalidateOnReturn(
  isMyRoute: (urlPath: string) => boolean,
  reload: () => void,
): void {
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);
  let previousPath: string | null = null;

  const subscription = router.events
    .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
    .subscribe((event) => {
      const path = urlPath(event.urlAfterRedirects);
      if (previousPath === null) {
        previousPath = path;
        return;
      }

      const wasMine = isMyRoute(previousPath);
      previousPath = path;
      if (!wasMine && isMyRoute(path)) {
        reload();
      }
    });

  destroyRef.onDestroy(() => subscription.unsubscribe());
}
