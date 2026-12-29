# Changelog

All notable changes to `@didit-protocol/auth-nextjs` are documented in this file.

## [0.3.6] - 2026-12-29

### Changed

- A path or regular expression in the proxy's `protect` option now also covers every data address of its page. Everyone who uses `protect` should update.
  An expression for one exact page should allow a slash at the end, such as `/^\/account\/?$/`: the README has the details.
- Depends on `@didit-protocol/auth` 0.3.6 and `@didit-protocol/auth-react` 0.3.6.

## [0.3.5] - 2026-12-28

### Security

- Repairs a security fault in the proxy's `protect` option: the addresses under which some hosts keep the prefetch data of a prerendered page were treated as public. Everyone who uses `protect` should update.
  Paths and regular expressions now also cover the prefetch data of the pages they cover. A `protect` function still gets the request as it arrived: the README says what it has to compare.
  Pages that call `auth.protect()` themselves were not affected.

### Changed

- Depends on `@didit-protocol/auth` 0.3.5 and `@didit-protocol/auth-react` 0.3.5.

## [0.3.4] - 2026-12-26

### Security

- `getStepUp()` now returns the step-up's `amount` and `currency`, and the README's server example compares them. If your server checks only `approved`, also compare `amount` and `currency` for payouts, or `rule` for other actions, and accept each step-up id once.

### Changed

- Depends on `@didit-protocol/auth` 0.3.4 and `@didit-protocol/auth-react` 0.3.4.

## [0.3.3] - 2026-12-25

### Security

- A path in `protect` now also covers its other upper and lower case; use a regular expression if a public page differs only in case. Everyone who uses `protect` should update.
  A `signInUrl` that differs from a protected path only in case stays public in its exact spelling. A regular expression keeps its own flags: give it the `i` flag.

### Changed

- The README says to keep the proxy's `matcher` broad.
- Depends on `@didit-protocol/auth` 0.3.3 and `@didit-protocol/auth-react` 0.3.3.

## [0.3.2] - 2026-12-25

### Security

- Repairs a security fault in the proxy's `protect` option: some spellings of a protected address were treated as public. Everyone who uses `protect` should update.
  Paths and regular expressions are now also compared with the address in its decoded form, and an address that cannot be decoded counts as protected.
  Pages and handlers that call `auth.protect()` or check `auth()` themselves were not affected.

### Changed

- The README says what a `protect` function has to do itself, when upper and lower case matter, and to check the session in pages and handlers too.
- Depends on `@didit-protocol/auth` 0.3.2 and `@didit-protocol/auth-react` 0.3.2.

## [0.3.1] - 2026-12-24

### Fixed

- A page response on which the proxy refreshes or clears the session cookies is now sent with `Cache-Control: private, no-store`, so a CDN or other shared cache cannot store it and hand those cookies to someone else.
  Pages whose session is unchanged keep their own caching.
  The proxy's own `/auth/*` responses now send `private, no-store` instead of `no-store`.
- Return paths that normalize to another origin (such as backslash-prefixed paths) are refused and fall back to a safe local path.

### Changed

- Depends on `@didit-protocol/auth` 0.3.1 and `@didit-protocol/auth-react` 0.3.1.

## [0.3.0] - 2026-11-25

### Changed

- Depends on `@didit-protocol/auth` 0.3.0 and `@didit-protocol/auth-react` 0.3.0: sign-in requests from your
  pages carry device evidence instead of a bot score (see the changelog of `@didit-protocol/auth`). No change
  of its own.

## [0.2.0] - 2026-11-12

### Fixed

- A browser that asks to reauthenticate after its session has ended is sent to the sign-in page, with
  `redirect_url`, instead of being answered with JSON. A call from the client components still gets `401`.
- A new sign-in is no longer refused when Didit cannot end the earlier session of that browser.

### Changed

- Depends on `@didit-protocol/auth` 0.2.0 and `@didit-protocol/auth-react` 0.2.0: device signals are sent
  with sign-in calls by default.

## [0.1.0] - 2026-10-27

First release of Didit Authentication for the Next.js App Router, with
session cookies the browser cannot read.

### Added
- `diditAuthProxy()` for `proxy.ts` (Next.js 16) or `middleware.ts`: hosted sign-in with PKCE, the callback, sign-out, httpOnly session cookies, refresh and protected paths.
- `auth()` and `auth.protect()` for server components, route handlers and server actions.
- `<DiditAuth>` that renders signed in or out from the first server render, and the `@didit-protocol/auth-react` components and hooks.
- The Frontend API comes from `DIDIT_PUBLISHABLE_KEY`, the application origin the key names; there is no `DIDIT_FRONTEND_API`.
- `useAuth().stepUp({ action })` and `handleStepUpCallback()` through `POST /auth/step-up` and `GET /auth/step-up/{id}`, and `auth().getStepUp(id)` on the server. `/auth/reauthenticate` signs the person in again.
- Headless sign-in steps on `useAuth()`, including `protection_required`: they run in the browser and `POST /auth/exchange` completes them, so the tokens stay in httpOnly cookies.
