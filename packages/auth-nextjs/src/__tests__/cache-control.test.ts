import { privateNoStore } from "../server/cache-control";

describe("privateNoStore", () => {
  it("marks a response without caching headers private and not storable", () => {
    expect(privateNoStore(null)).toBe("private, no-store");
    expect(privateNoStore("")).toBe("private, no-store");
  });

  it("drops every directive that lets a cache keep the response", () => {
    expect(privateNoStore("public, max-age=600, s-maxage=600, stale-while-revalidate=60, stale-if-error=60, immutable")).toBe(
      "private, no-store"
    );
    expect(privateNoStore("s-maxage=31536000")).toBe("private, no-store");
    expect(privateNoStore("Public, MAX-AGE=60")).toBe("private, no-store");
  });

  it("keeps stricter directives already set, without repeating its own", () => {
    expect(privateNoStore("no-store")).toBe("private, no-store");
    expect(privateNoStore("private, no-cache, must-revalidate, max-age=0")).toBe(
      "private, no-store, no-cache, must-revalidate, max-age=0"
    );
    expect(privateNoStore("public, max-age=600, proxy-revalidate, no-transform")).toBe("private, no-store, proxy-revalidate, no-transform");
  });
});
