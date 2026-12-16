import type { Locale } from "./locales";
import { localeHref } from "./locales";

/**
 * Canonical origin. `www.` and plain HTTP redirect here at the edge (nginx),
 * so every absolute URL the site emits — canonicals, hreflang, sitemap,
 * Open Graph, JSON-LD — uses this host.
 */
export const SITE_URL = "https://driftsports.app";

export const SITE_NAME = "Drift Tennis";

export const CONTACT_EMAIL = "serve@driftsports.app";

/**
 * Club Admin, the console clubs and coaches sign in to. A separate origin, not
 * a route on this site, so these are absolute URLs everywhere they are used.
 *
 * Sign-up points at `/request-club` rather than `/signup`: self-service signup
 * was replaced by the club-request -> approval -> magic-link setup flow, and
 * `/signup` now only redirects here (club-admin/app/signup/page.tsx). Linking
 * the redirect would cost a hop for nothing.
 *
 * Coaches do not need approval to create an account, so they have their own
 * self-service page.
 */
export const CLUB_ADMIN_URL = "https://admin.driftsports.app";
export const CLUB_SIGN_IN_URL = CLUB_ADMIN_URL;
export const CLUB_SIGN_UP_URL = `${CLUB_ADMIN_URL}/request-club`;
export const COACH_SIGN_UP_URL = `${CLUB_ADMIN_URL}/coach-signup`;

/** Players register in the mobile app. Android only for now. */
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=app.driftsports.drift";

/** `og:locale` values, one per supported locale. */
export const OG_LOCALE: Record<Locale, string> = {
  en: "en_US",
  fr: "fr_FR",
  es: "es_ES",
};

/** Absolute URL for a same-site path (always starting with `/`). */
export function absoluteUrl(path: string): string {
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

/** Same-site path for a page in a locale: `/`, `/fr`, `/es/waitlist`, … */
export function localizedPath(locale: Locale, path: string): string {
  const full = localeHref(locale, path === "/" ? "" : path);
  return full === "" ? "/" : full;
}

/**
 * Retired waitlist origin. Links to it are still out in the world, so
 * `proxy.ts` permanently redirects this host to the landing page. Overridable
 * so a local or staging run can exercise the redirect.
 */
export const WAITLIST_HOST =
  process.env.WAITLIST_HOST?.trim() || "waitlist.driftsports.app";
