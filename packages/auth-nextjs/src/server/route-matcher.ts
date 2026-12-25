import type { NextRequest } from "next/server";

export type RouteMatcher = string | RegExp | ReadonlyArray<string | RegExp> | ((request: NextRequest) => boolean);

// The escapes a browser writes itself: bytes beyond ASCII, a space and " % < > \ ` { }.
const BROWSER_ESCAPE = /^%(?:[89A-F][0-9A-F]|2[025]|3[CE]|5C|60|7[BD])$/;
// The characters that never need an escape.
const UNRESERVED = /^[\w.~-]$/;

function mapEscapes(path: string, map: (escape: string, character: string) => string): string {
  return path.replace(/%[0-9a-f]{2}/gi, (escape) => map(escape.toUpperCase(), String.fromCharCode(parseInt(escape.slice(1), 16))));
}

/** The path as a browser writes it. */
function browserSpelling(path: string): string {
  return mapEscapes(path, (escape, character) => (BROWSER_ESCAPE.test(escape) ? escape : character));
}

function covers(entry: string | RegExp, path: string): boolean {
  if (typeof entry !== "string") {
    entry.lastIndex = 0;
    return entry.test(path);
  }
  return path === entry || path.startsWith(entry.endsWith("/") ? entry : `${entry}/`);
}

function coversInAnyCase(entry: string, path: string): boolean {
  return covers(entry.toLowerCase(), path.toLowerCase());
}

/**
 * Whether the request's path is one of `matcher`'s: as it arrived or, unless `asRequested`, in its
 * decoded form, where a path also covers other upper and lower case. An expression keeps its own flags.
 * Next.js decodes a path once, so this does too. A path that cannot be decoded always is one of them.
 */
export function matches(matcher: RouteMatcher | undefined, request: NextRequest, asRequested = false): boolean {
  if (!matcher) return false;
  if (typeof matcher === "function") return matcher(request);
  const list: ReadonlyArray<string | RegExp> = typeof matcher === "string" || matcher instanceof RegExp ? [matcher] : matcher;
  const { pathname } = request.nextUrl;

  if (list.some((entry) => covers(entry, pathname))) return true;
  if (asRequested || list.length === 0) return false;
  let decoded: string;

  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  const browser = browserSpelling(pathname);
  // An entry may itself hold escapes (`/caf%C3%A9`, `/symbols/%2F`), so it is compared with those spellings too.
  const spellings = [decoded, browser, mapEscapes(pathname, (escape, character) => (UNRESERVED.test(character) ? character : escape))];

  // An expression can name what stays public, so its answer for an address in the browser's own spelling is final.
  return list.some((entry) =>
    spellings.some((path) => (typeof entry === "string" ? coversInAnyCase(entry, path) : browser !== pathname && covers(entry, path)))
  );
}
