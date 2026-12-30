# Changelog

All notable changes to `@didit-protocol/sdk-web` will be documented in this file.

## [0.9.0] - 2026-12-30

### Changed
- `startVerification` opens only absolute `https:` addresses, on any host, so your own verification domain keeps working, and `http:` on `localhost`, `127.0.0.1` and `[::1]` for development. Any other address, a relative one included, opens nothing and ends in the `failed` result and the `error` state. **If you test over a local network address without https, switch to `https:` or `localhost` before you update.**
- The modal applies the same rule to the address of a transaction action. When it is refused, nothing opens and `onActionCompleted` receives the submitted transaction.

## [0.8.0] - 2026-12-24

### Added
- The verification iframe, in a modal and embedded, also allows the motion sensors (`accelerometer`, `gyroscope`, `magnetometer`), so the hosted flow can read how the device moves while a photo or video is taken. If your site sends a `Permissions-Policy` header that turns these sensors off, they stay off. The iframe of a transaction action, such as a wallet ownership proof, does not get them.

### Changed
- `travelRule.status` is now optional when you submit a transaction. Leave it out: Didit sets the status of the exchange. The README example already did this, but TypeScript refused it. If you send a status, it still travels with the request. TypeScript code that reads `status` from `DiditTravelRuleDetails` must now allow for `undefined`.
- On a phone held sideways the modal fills the screen, as it already did upright, and its close button stays clear of the display cutout. Computers, tablets and unfolded foldables keep the floating card.
- Requires `@didit-protocol/signals` 0.3.0. A transaction request now carries facts about how the page is driven, and Didit's servers decide the automation score instead of the page. If your own code imports `@didit-protocol/signals/device`, read the [signals changelog](packages/signals/CHANGELOG.md) first: 0.3.0 removes that entry.

### Fixed
- With `closeModalOnComplete: false`, closing the modal after a completed verification no longer asks "Exit verification?" and no longer reports a second result, `cancelled`. Closing a verification that is still in progress works as before.

## [0.7.0] - 2026-11-24

### Changed
- In a sandbox session the hosted flow starts with a strip above its top bar. The modal's close button now sits under that strip, on the top bar, instead of over it. The flow reports the strip's height in its layout message (`topInset`), and nothing needs to be configured. A live session, and a page that reports no height, keep the button where it was.

## [0.6.0] - 2026-11-12

### Added
- A verification opened by the SDK is told the device id the page already keeps for Didit, when it keeps one (it has sent events, transactions or sign-ins with `@didit-protocol/signals`). A browser gives the verification's frame storage of its own, apart from the page's, so until now a verification and the same site's events never shared a device id. The id travels as the `sdk_device_id` query parameter of the verification URL. A page that keeps no id gets none created: no cookie and no storage entry are added.
- `getStoredDeviceId()`, re-exported from `@didit-protocol/signals`.

### Changed
- Requires `@didit-protocol/signals` 0.2.0.

## [0.5.3] - 2026-11-01

### Changed
- The modal opens at the size of the flow's first screen: 960 x 660 for the computer handoff card on a window of 1000 px or more, and phone-sized steps of 440 x 860. Moving between them resizes it once.
- While the flow loads, the modal already shows that card with the spinner inside it, in the device's light or dark theme. The flow stays hidden until it reports its first layout, and a 3 second fallback means the modal can never hang.

### Fixed
- The host page no longer shows around a full-screen modal on a phone.

## [0.5.1] - 2026-10-31

### Added
- The verification iframe, in a modal and embedded, also allows `digital-credentials-get`, so the hosted flow can ask a digital ID wallet such as Google Wallet for the user's ID through the W3C Digital Credentials API without leaving the SDK.

### Fixed
- A failed launch keeps the SDK in the `error` state with its `errorMessage` instead of silently returning to `idle`, and starting again clears it.
- Closing or completing a verification reports the `idle` state through `onStateChange`.
- A verification the user closes by hand reports the session the flow already announced in the `cancelled` result.
- Embedded mode fails a launch with a clear error when its host element is missing, instead of rendering an overlay it never shows.
- Focusing the exit confirmation keeps its title visible in Safari.

## [0.5.0] - 2026-11-01

### Added
- `DiditSdk.shared.submitEvent()` queues end-user events (sign-up, login, failed login, logout, password reset, MFA, device change) for Didit's event monitoring with a monitoring token minted by your backend. Events are batched to `POST /v1/events/batch/` with the `X-Monitoring-Token` header and the device fingerprint, and sent when 25 are waiting, every 5 seconds and when the page is hidden or closed.
- Re-exports the `@didit-protocol/signals` API: `submitEvent`, `flush`, `configureEvents`, `DiditEventError`, `DEFAULT_EVENTS_BASE_URL`, `getDeviceFingerprintPayload`, `buildFingerprintHeaders` and their types.
- The modal grows to the redesigned flow's handoff card once the hosted page reports its layout with a `didit:layout` message: 960px by 660px on windows 1024px and wider (at most 90% of the window), 500px wide and as tall as the page's content (at most 90% of the window) on narrower windows, and full screen at 540px and below. Its close button becomes a 44px circle that follows the page's theme and text direction. Pages that report no layout keep the 500px by 700px modal, and embedded mode keeps filling its host element.
- The verification URL carries `sdk_presentation` (`modal` or `embedded`) and, in a modal, `sdk_close_button` (`true` or `false`), so the hosted page knows how the SDK shows it.

### Changed
- The device fingerprint moved into the new `@didit-protocol/signals` package, now a dependency. Transaction submissions send the same fingerprint as before.
- npm ES module and CommonJS imports share `@didit-protocol/signals`. Existing standalone `dist/didit-sdk.esm.js` and script-tag URLs remain self-contained. The CommonJS package entry uses a `.cjs` extension for Node compatibility.
- The verification iframe, in a modal and embedded, also allows `clipboard-write`, so the hosted flow's copy buttons work inside the SDK.

### Fixed
- The exit confirmation is announced as a dialog, and its Exit control is a button that works from the keyboard. Focus stays inside the confirmation while it is open and goes back to where it was when the user continues. In the redesigned flow's modal, a confirmation taller than the modal at a large text size scrolls, wraps long words and opens again at its title.

## [0.4.0] - 2026-09-19

### Added
- The native SDKs' four camera options on `DiditSdkConfiguration`, with the same names, defaults and semantics: `defaultDocumentCamera` (`'back'`), `defaultLivenessCamera` (`'front'`), `showDocumentCameraSwitchButton` (`true`) and `showLivenessCameraSwitchButton` (`true`). Open the face (passive liveness) capture on the rear camera, or lock either capture step to one lens by hiding its in-capture camera switcher.
- The options are forwarded to the hosted verification page as the `document_camera`, `liveness_camera`, `document_camera_switch` and `liveness_camera_switch` query parameters of the verification URL. A device without the requested camera keeps the one it has, and the switcher stays hidden on single-camera devices.
- `CameraLens` type export (`'front' | 'back'`). A lens or switcher flag of the wrong type is ignored with a console warning instead of being forwarded.

## [0.3.1] - 2026-09-07

### Fixed
- Keep the verification iframe within its modal on short desktop and landscape viewports so the hosted flow remains scrollable to the end.
- Derive the exported `SDK_VERSION` and its TypeScript declaration from the package version across every build format.
- Keep embedded mode filling its host element's content box instead of inheriting the modal's 700px height cap.

### Changed
- Add browser-level modal layout coverage for desktop, mobile, landscape, resizing, embedded mode, scrolling, and exit controls.

## [0.3.0] - 2026-09-01

### Added
- `submitTransaction()` for browser-side transaction monitoring submissions using scoped transaction tokens.
- Automatic device intelligence collection for transaction submissions.
- Wallet ownership action flows with bounded post-action polling and completion callbacks.
- Bosnian (`bs`), Kazakh (`kk`), Kyrgyz (`ky`), and Albanian (`sq`) modal translations.

### Fixed
- Isolate events, keyboard handling, and body scroll locking when multiple SDK modals are open.
- Restore body scrolling after an already-open modal is opened again and then closed.
- Abort transaction polling during teardown and on terminal authentication errors.
- Preserve the verification-only contract of `isPresented` and expose action modal state separately.
- Reject malformed transaction responses instead of returning fabricated empty identifiers or statuses.

## [0.2.1] - 2026-05-21

### Added
- Mongolian (`mn`) language support for the modal UI.

## [0.2.0] - 2026-04-30

### Added
- Allow origin when it matches the instantation url

## [0.1.9] - 2026-03-04

### Fixed
- Improve Czech (cs) translation wording for the exit confirmation dialog.

## [0.1.8] - 2026-03-04

### Added
- Internationalization (i18n) for modal UI with support for 49 languages.
- Automatic language detection from verification URL path, with fallback to `navigator.language` and then English.
- New `translations.ts` module with full translation map and `getTranslations()` helper.
- New `detectLanguageFromUrl()` utility function.
- `languages` constant array with all supported language codes.

### Supported languages
ar, bg, bn, ca, cnr, cs, da, de, el, en, es, et, fa, fi, fr, he, hi, hr, hu, hy, id, it, ja, ka, ko, lt, lv, mk, ms, nl, no, pl, pt-BR, pt, ro, ru, sk, sl, so, sr, sv, th, tr, uk, uz, vi, zh-CN, zh-TW, zh

## [0.1.7] - 2026-02-26

### Changed
- Refine loading spinner: use `rem` units and thinner stroke.

## [0.1.6] - 2026-02-26

### Fixed
- Fix Safari height bug by changing `vh` to `dvh` for modal height.

### Changed
- Improve close button positioning on the modal.

## [0.1.5] - 2026-02-26

### Changed
- Update README with integration guides and API reference.
- Remove non-general parameters from completed session event.
- Remove internal `ready` state.

## [0.1.4] - 2026-02-26

### Added
- Embedded mode for rendering verification inline instead of a modal overlay.

### Fixed
- Fix error event handling.

## [0.1.3] - 2026-02-26

### Added
- `close()` method exposed as a configurable parameter.

## [0.1.2] - 2026-02-26

### Changed
- Remove internal ready event.

## [0.1.0] - 2026-02-26

### Added
- Initial release.
- Modal and iframe-based verification flow.
- Singleton SDK pattern (`DiditSdk.shared`).
- ESM, CommonJS, and UMD builds.
- Configurable options: `zIndex`, `showCloseButton`, `showExitConfirmation`, `loggingEnabled`, `closeModalOnComplete`.
- Event system with granular verification events.
- State management with `onStateChange` callback.
