import { currentSpace } from '../spaces';

/** Marks the history entry below the first page of a visit. */
type Floor = { tikoFloor?: boolean } | null;

/**
 * The browser's arrows stay inside the space.
 *
 * A page restored from the browser's memory is loaded again: after a sign-out, the back arrow must
 * not show the closed space, nor the sign-in form of a session that is open since.
 *
 * At the staff address, one more history entry is placed below the first page: the back arrow stops
 * on it and returns to that page instead of leaving for the site or the sign-in form. A page cannot
 * switch the arrows off, and browsers skip this entry until the person has clicked once in the page.
 */
export function stayInside() {
  window.addEventListener('pageshow', event => { if (event.persisted) window.location.reload(); });
  if (currentSpace() !== 'staff') return;

  // before the router's own listener: the page on screen does not change
  window.addEventListener('popstate', event => {
    if (!(event.state as Floor)?.tikoFloor) return;
    event.stopImmediatePropagation();
    window.history.forward();
  });

  const visit = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const onFloor = (window.history.state as Floor)?.tikoFloor;
  if (visit && visit.type !== 'navigate' && !onFloor) return; // reloaded: the entry is already there
  const page = window.location.href;
  // never keep the one-time code of a sign-in in the history
  const floor = window.location.pathname === '/auth/return' ? '/access' : page;
  window.history.replaceState({ tikoFloor: true }, '', floor);
  window.history.pushState(null, '', page);
}
