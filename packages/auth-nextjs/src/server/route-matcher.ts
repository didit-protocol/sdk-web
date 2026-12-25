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

/** The path in the forms an entry may be written in, or null when it cannot be decoded. */
function spellings(path: string): string[] | null {
  try {
    // An entry may itself hold escapes (`/caf%C3%A9`, `/symbols/%2F`).
    return [
      decodeURIComponent(path),
      browserSpelling(path),
      mapEscapes(path, (escape, character) => (UNRESERVED.test(character) ? character : escape))
    ];
  } catch {
    return null;
  }
}

/** The path in lower case. Next.js knows its base path only in the exact case, so it reads the lowered address again. */
function lowerCasePath(request: NextRequest): string {
  const url = request.nextUrl.clone();

  url.href = url.href.toLowerCase();
  return url.pathname;
}

function covers(entry: string | RegExp, path: string): boolean {
  if (typeof entry !== "string") {
    entry.lastIndex = 0;
    return entry.test(path);
  }
  return path === entry || path.startsWith(entry.endsWith("/") ? entry : `${entry}/`);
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
  const decoded = spellings(pathname);

  if (!decoded) return true;
  // Decoding can bring back upper case (`%41`), so the decoded forms are lowered too.
  const lowered = [...decoded, ...(spellings(lowerCasePath(request)) ?? [])].map((path) => path.toLowerCase());
  // An expression can name what stays public, so its answer for an address in the browser's own spelling is final.
  const isBrowserSpelling = browserSpelling(pathname) === pathname;

  return list.some((entry) =>
    typeof entry === "string"
      ? lowered.some((path) => covers(entry.toLowerCase(), path))
      : !isBrowserSpelling && decoded.some((path) => covers(entry, path))
  );
}
