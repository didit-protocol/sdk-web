// Directives that let a cache keep or reuse a response. `private, no-store` replaces them.
const STORABLE = new Set(["public", "private", "no-store", "s-maxage", "stale-while-revalidate", "stale-if-error", "immutable"]);

/**
 * The `Cache-Control` for a response that carries session cookies: `private, no-store`, plus any
 * stricter directive already set (such as `no-cache` or `must-revalidate`). Nothing that lets a
 * shared cache keep the response survives.
 */
export function privateNoStore(existing: string | null): string {
  const kept = (existing ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      const [name, value] = part.split("=").map((piece) => piece.trim().toLowerCase());

      if (STORABLE.has(name)) return false;
      // `max-age=0` still says "do not reuse"; a positive one would let the browser reuse the page.
      return name !== "max-age" || value === "0";
    });

  return ["private", "no-store", ...kept].join(", ");
}
