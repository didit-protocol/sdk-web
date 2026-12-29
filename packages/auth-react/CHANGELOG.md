# Changelog

All notable changes to `@didit-protocol/auth-react` are documented in this file.

## [0.3.6] - 2026-12-29

### Changed

- Version alignment with `@didit-protocol/auth-nextjs` 0.3.6: update it if you use its `protect` option. No code change of its own.

## [0.3.5] - 2026-12-28

### Changed

- Version alignment with `@didit-protocol/auth-nextjs` 0.3.5: update it if you use its `protect` option. No code change of its own.

## [0.3.4] - 2026-12-26

### Added

- A step-up result carries `amount` and `currency`, as Didit recorded them, so your server can check that an approval was given for the payout it is about to make.

### Changed

- Depends on `@didit-protocol/auth` 0.3.4.

## [0.3.3] - 2026-12-25

### Changed

- Version alignment with `@didit-protocol/auth-nextjs` 0.3.3: update it if you use its `protect` option. No code change of its own.

## [0.3.2] - 2026-12-25

### Changed

- Version alignment with `@didit-protocol/auth-nextjs` 0.3.2, which repairs a security fault: update it if you use its `protect` option. No code change of its own.

## [0.3.1] - 2026-12-24

Released with `@didit-protocol/auth` 0.3.1.

### Fixed

- Return paths that normalize to another origin (such as backslash-prefixed paths) are refused and fall back to a safe local path.

## [0.3.0] - 2026-11-25

Released with `@didit-protocol/auth` 0.3.0.

### Changed

- The "Powered by Didit" lockup uses the current Didit wordmark. The ring stays the registered Didit isotype.

## [0.2.0] - 2026-11-12

### Fixed

- Components no longer wait forever when the session cannot be loaded: `useAuth()`, `<SignedIn>` and
  `<SignedOut>` read as signed out, so a protected screen shows its guest state.
- Two `<DiditAuth>` providers on one page stay in agreement: a sign-in or sign-out in one is followed by the other.
- A token refresh that arrives before the first session read no longer signs the person out.
- The browser language is read after mount, so server rendering and hydration agree.
- A return from Didit that does not complete (a step-up another person finished, a cancelled or expired
  sign-in) no longer shows the person as signed out: whoever was signed in before stays signed in, and the
  console names the reason.

### Changed

- Released with `@didit-protocol/auth` 0.2.0, which sends device signals with sign-in calls by default.

## [0.1.0] - 2026-10-27

First release of the React components and hooks for Didit Authentication.

### Added
- `<DiditAuth publishableKey>`, `<SignIn />`, `<SignUp />`, `<SignedIn>`, `<SignedOut>`, `<UserButton />` and `<ConnectedAgents />`, with `useAuth()` and `useUser()`.
- Light, dark and device themes; English, Spanish, French, German and Japanese.
- `@didit-protocol/auth-react/provider`, the components on any `AuthClient`.
- `useAuth().stepUp({ action })` and `handleStepUpCallback()` run your application's step-up rules; `reauthenticate()` signs the person in again.
- Headless sign-in steps on `useAuth()` (`password`, `emailCode`, `phone`, `protection`, `mfa`), including the `protection_required` answer of bot and risk protection.
