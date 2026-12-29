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

// How Next.js and its hosts name the data they keep for a page, to load it ahead of a visit:
// `/account.segments/account/__PAGE__.segment.rsc`, `/account.prefetch.rsc` and `/account.rsc`.
const SEGMENT_DATA = /\.segment(?:\.rsc)?\/?$/i;
const PREFETCH_DATA = /\.prefetch(?:\.rsc)?\/?$/i;
const RSC_DATA = /\.rsc\/?$/i;

// No page has this many names. A path with more counts as protected, so a long address stays cheap to compare.
const MAX_PATHS = 100;

/** The path itself and every page whose data it can be the address of. */
function withPages(path: string): string[] {
  const paths = new Set([path]);

  function addPage(page: string): void {
    paths.add(page);
    // Next.js stores / under /index and prefixes pages under /index with another /index.
    const lower = page.toLowerCase();
    if (lower === "/index" || lower === "/index/") paths.add("/");
    else if (lower === "/index/index" || lower.startsWith("/index/index/")) paths.add(page.slice("/index".length));
  }

  // A page name can itself end like the address of data, so the loop also visits each page it adds.
  for (const address of paths) {
    if (paths.size > MAX_PATHS) break;
    if (RSC_DATA.test(address)) addPage(address.replace(RSC_DATA, ""));
    if (PREFETCH_DATA.test(address)) addPage(address.replace(PREFETCH_DATA, ""));
    if (SEGMENT_DATA.test(address)) {
      // Both the page name and the segment path can contain .segments/.
      for (const marker of address.matchAll(/\.segments\//gi)) addPage(address.slice(0, marker.index));
    }
  }
  return [...paths];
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
 * Every address of a page's data is also judged as that page, never instead of its own name.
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
  const spellings = new Set([
    pathname,
    decoded,
    browser,
    mapEscapes(pathname, (escape, character) => (UNRESERVED.test(character) ? character : escape))
  ]);
  const [asSent, ...others] = Array.from(spellings, withPages);
  if ([asSent, ...others].some((pages) => pages.length > MAX_PATHS)) return true;
  const paths = asSent.concat(...others);

  // An expression can name what stays public, so its answer for an address in the browser's own spelling is final.
  return list.some((entry) => {
    if (typeof entry !== "string") return (browser === pathname ? asSent : paths).some((path) => covers(entry, path));
    const lower = entry.toLowerCase();

    return paths.some((path) => covers(lower, path.toLowerCase()));
  });
}
