import { DestroyRef, Signal, afterNextRender, inject, signal } from "@angular/core";
import { injectIsBrowser } from "../../../core/composables/is-browser";

/** Tailwind's `sm` breakpoint (`40rem`, not `640px`, so a larger browser font size moves the CSS
 * and this query together): from this width the floating desktop card replaces the bottom sheet. */
const DESKTOP_QUERY = "(min-width: 40rem)";

/**
 * Whether the viewport is wide enough for the floating desktop layer card, so each host can build
 * only the layer UI that is on screen instead of building both and hiding one with CSS (the hidden
 * one kept re-rendering its countdown rings with every tick).
 *
 * `null` until the browser has measured: on the server, during hydration, and in a browser without
 * `matchMedia`. A host renders its UI in that state (both hosts do, as the CSS-only layout always
 * did, and the `sm:` classes pick the visible one), so the first client render matches the server
 * HTML, which cannot know the width. Nothing touches `window` until `afterNextRender`, which takes
 * the first measurement; a `change` listener then keeps it right across a resize or a rotation.
 */
export function injectIsDesktopLayout(): Signal<boolean | null> {
  const isDesktop = signal<boolean | null>(null);
  const isBrowser = injectIsBrowser();
  const destroyRef = inject(DestroyRef);
  afterNextRender(() => {
    if (!isBrowser || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia(DESKTOP_QUERY);
    const measure = () => isDesktop.set(query.matches);
    measure();
    query.addEventListener("change", measure);
    destroyRef.onDestroy(() => query.removeEventListener("change", measure));
  });
  return isDesktop.asReadonly();
}
