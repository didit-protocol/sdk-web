import { expect, test } from "@playwright/test";

// Needs only the running app: no Frontend API and no mailbox.
test("a protected path leads to sign-in however it is written", async ({ baseURL, request }) => {
  for (const path of [
    "/account",
    "/%61ccount",
    "/acc%6Funt/agents",
    "/account%2Fagents",
    "//account",
    "/account/",
    "/ACCOUNT",
    "/Account/agents",
    "/%zz/account",
    "/%61ccount?_rsc=1"
  ]) {
    let response = await request.get(`${baseURL}${path}`, { maxRedirects: 0 });

    // Next.js first redirects a repeated or trailing slash to the plain path.
    if (response.status() === 308) response = await request.get(new URL(response.headers().location, baseURL).href, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expect(new URL(response.headers().location, baseURL).pathname, path).toBe("/auth/sign-in");
  }
  // Not the protected page: Next.js decodes a path once.
  for (const path of ["/accounts", "/%2561ccount"]) expect((await request.get(`${baseURL}${path}`, { maxRedirects: 0 })).status(), path).toBe(404);
});
