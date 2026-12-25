import type { NextRequest } from "next/server";

export type RouteMatcher = string | RegExp | ReadonlyArray<string | RegExp> | ((request: NextRequest) => boolean);

// Next.js decodes a path once and an app may decode a parameter again. Nothing honest goes deeper.
const MAX_DECODES = 3;

function decodeSegments(path: string): string {
  return path
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");
}

/** One slash between segments, no dot segments and no slash at the end. */
function normalize(path: string): string {
  const segments: string[] = [];

  for (const segment of path.split(/[\\/]+/)) {
    if (segment === "..") segments.pop();
    else if (segment && segment !== ".") segments.push(segment);
  }
  return `/${segments.join("/")}`;
}

/** Every way the router, a file lookup or the app can read this path, or `null` when it has no clear reading. */
function readings(path: string): string[] | null {
  try {
    decodeURIComponent(path);
  } catch {
    return null;
  }
  const found = [path, normalize(path)];
  let current = path;

  for (let round = 0; ; round += 1) {
    const decoded = decodeSegments(current);

    if (decoded === current) return found;
    if (round === MAX_DECODES) return null;
    found.push(decoded, normalize(decoded));
    current = decoded;
  }
}

function covers(entry: string, paths: string[]): boolean {
  const root = normalize(decodeSegments(entry)).toLowerCase();
  const prefix = root === "/" ? root : `${root}/`;

  // Next.js matches the source of a rewrite in any case, so a path in other letters can reach the same page.
  return paths.some((path) => path.toLowerCase() === root || path.toLowerCase().startsWith(prefix));
}

/** Whether the request's path is one of `matcher`'s, however it is written. An unreadable path always is. */
export function matches(matcher: RouteMatcher | undefined, request: NextRequest): boolean {
  if (!matcher) return false;
  if (typeof matcher === "function") return matcher(request);
  const list: ReadonlyArray<string | RegExp> = typeof matcher === "string" || matcher instanceof RegExp ? [matcher] : matcher;

  if (list.length === 0) return false;
  const paths = readings(request.nextUrl.pathname);

  if (!paths) return true;
  // An expression may be written for the encoded spelling (`/caf%C3%A9`), which has one canonical form.
  const spellings = [...new Set([...paths, ...paths.map(encodeURI)])];

  return list.some((entry) =>
    typeof entry === "string"
      ? covers(entry, paths)
      : spellings.some((path) => {
          entry.lastIndex = 0;
          return entry.test(path);
        })
  );
}
