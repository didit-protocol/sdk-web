import {
  CAMERA_LENSES,
  CAMERA_QUERY_PARAMS,
  DEFAULT_CONFIG,
  DEVICE_ID_QUERY_PARAM,
  PRESENTATION_QUERY_PARAMS,
  RTL_LANGUAGES,
  languages
} from "./constants";
import type { CameraLens, DiditSdkConfiguration } from "./types";

class SDKLogger {
  private static _enabled = false;

  static get isEnabled(): boolean {
    return this._enabled;
  }

  static set isEnabled(value: boolean) {
    this._enabled = value;
  }

  static log(...args: unknown[]): void {
    if (this._enabled) {
      console.log("[DiditSDK]", ...args);
    }
  }

  static warn(...args: unknown[]): void {
    if (this._enabled) {
      console.warn("[DiditSDK]", ...args);
    }
  }

  static error(...args: unknown[]): void {
    if (this._enabled) {
      console.error("[DiditSDK]", ...args);
    }
  }
}

export { SDKLogger };

export function generateModalId(): string {
  return `didit-modal-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export function isAllowedOrigin(origin: string, url: string): boolean {
  try {
    const originURL = new URL(origin);
    const urlURL = new URL(url);
    return originURL.hostname.endsWith(".didit.me") || originURL.hostname === urlURL.hostname;
  } catch {
    return false;
  }
}

const LOOPBACK_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Throws unless the SDK may open the address in its frame: an absolute `https:` URL on any
 * host, so custom domains work, or `http:` on this computer for local development.
 */
export function assertVerificationUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid options: url must be an absolute https URL");
  }
  if (parsed.protocol === "https:") return;
  if (parsed.protocol === "http:" && LOOPBACK_HOSTNAMES.includes(parsed.hostname)) return;
  throw new Error("Invalid options: url must use https (http is allowed on localhost only)");
}

export function createVerificationError(
  type: "sessionExpired" | "networkError" | "cameraAccessDenied" | "unknown",
  customMessage?: string
): { type: typeof type; message: string } {
  const messages = {
    sessionExpired: "Your verification session has expired.",
    networkError: "A network error occurred. Please try again.",
    cameraAccessDenied: "Camera access is required for verification.",
    unknown: customMessage || "An unknown error occurred."
  };

  return {
    type,
    message: customMessage || messages[type]
  };
}

function isCameraLens(value: unknown): value is CameraLens {
  return (CAMERA_LENSES as readonly unknown[]).includes(value);
}

const CAMERA_LENS_OPTIONS = ["defaultDocumentCamera", "defaultLivenessCamera"] as const;
const CAMERA_SWITCH_OPTIONS = ["showDocumentCameraSwitchButton", "showLivenessCameraSwitchButton"] as const;

/**
 * The URL the verification iframe loads: the integrator's URL with the
 * configuration options the hosted page reads from its query string.
 *
 * The camera options (the same four the native SDKs expose) become query
 * parameters: `defaultDocumentCamera` -> `document_camera=<lens>`,
 * `defaultLivenessCamera` -> `liveness_camera=<lens>`,
 * `showDocumentCameraSwitchButton` -> `document_camera_switch=true|false`,
 * `showLivenessCameraSwitchButton` -> `liveness_camera_switch=true|false`.
 * How the SDK presents the flow is always added: `sdk_presentation=modal|embedded`
 * and, in a modal, `sdk_close_button=true|false`. `storedDeviceId`, when the
 * page has one, is added as `sdk_device_id`.
 * Each parameter is set (not appended) so the configuration wins over a value
 * already on the URL; existing query parameters and the hash are kept. A
 * value of the wrong shape is ignored with a warning rather than forwarded,
 * and a URL the browser cannot parse is returned as it came (the SDK refuses
 * it before it opens anything, see assertVerificationUrl).
 */
export function buildVerificationUrl(
  url: string,
  configuration: DiditSdkConfiguration = {},
  storedDeviceId: string | null = null
): string {
  const params = presentationParams(configuration);
  // The id this page already keeps for Didit (see getStoredDeviceId): the flow in the frame, whose
  // own storage the browser keeps apart from this page's, can then be told apart as the same
  // device as this site's events. Absent when the page keeps none; nothing is created for it.
  if (storedDeviceId) params.push([DEVICE_ID_QUERY_PARAM, storedDeviceId]);
  for (const option of CAMERA_LENS_OPTIONS) {
    const value = configuration[option];
    if (value === undefined) continue;
    if (!isCameraLens(value)) {
      SDKLogger.warn(`Ignoring ${option}: expected "front" or "back", got`, value);
      continue;
    }
    params.push([CAMERA_QUERY_PARAMS[option], value]);
  }
  for (const option of CAMERA_SWITCH_OPTIONS) {
    const value = configuration[option];
    if (value === undefined) continue;
    if (typeof value !== "boolean") {
      SDKLogger.warn(`Ignoring ${option}: expected a boolean, got`, value);
      continue;
    }
    params.push([CAMERA_QUERY_PARAMS[option], value ? "true" : "false"]);
  }
  try {
    const parsed = new URL(url);
    params.forEach(([name, value]) => parsed.searchParams.set(name, value));
    return parsed.toString();
  } catch {
    return url;
  }
}

function presentationParams(configuration: DiditSdkConfiguration): Array<[string, string]> {
  if (configuration.embedded) {
    return [[PRESENTATION_QUERY_PARAMS.presentation, "embedded"]];
  }
  const closeButton = configuration.showCloseButton ?? DEFAULT_CONFIG.showCloseButton;
  return [
    [PRESENTATION_QUERY_PARAMS.presentation, "modal"],
    [PRESENTATION_QUERY_PARAMS.closeButton, closeButton ? "true" : "false"]
  ];
}

export function isRtlLanguage(language: string): boolean {
  return RTL_LANGUAGES.includes(language.split("-")[0]);
}

export function detectLanguageFromUrl(url: string): string {
  try {
    const { pathname } = new URL(url);
    const firstSegment = pathname.split("/").filter(Boolean)[0];
    if (firstSegment && languages.includes(firstSegment)) {
      return firstSegment;
    }
  } catch {
    // we get it from the browser
  }

  const browserLang = navigator.language;
  if (languages.includes(browserLang)) return browserLang;
  const baseLang = browserLang.split("-")[0];
  if (languages.includes(baseLang)) return baseLang;

  return "en";
}
