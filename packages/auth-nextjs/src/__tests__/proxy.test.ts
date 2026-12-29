import { NextRequest } from "next/server";

import { codeChallenge } from "../server/pkce";
import { diditAuthProxy } from "../server/proxy";
import type { RouteMatcher } from "../server/route-matcher";
import { resetCaches } from "../server/session-cache";
import { coreFixture, ENV, FRONTEND_API, KEYS, recorded, replay } from "./replay";

const APP = "http://localhost:3000";
const issued = recorded.tokenIssued.body;
const rotated = recorded.tokenRotated.body;
const grantId = recorded.grants.body.results[0].id;
const sessionEnd = Math.floor(Date.parse(recorded.session.body.expires_at) / 1000);

function request(
  path: string,
  init: { method?: string; cookies?: Record<string, string>; headers?: Record<string, string>; body?: unknown } = {}
) {
  const cookie = Object.entries(init.cookies ?? {})
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join("; ");

  return new NextRequest(`${APP}${path}`, {
    method: init.method ?? "GET",
    headers: { ...(cookie ? { cookie } : {}), ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
  });
}

const signedIn = { didit_at: issued.access_token, didit_rt: `${sessionEnd}.${issued.refresh_token}` };
const expired = { didit_rt: `${sessionEnd}.${issued.refresh_token}` };
const fromApp = { "x-didit-auth": "fetch", origin: APP, "sec-fetch-site": "same-origin" };

let proxy: ReturnType<typeof diditAuthProxy>;

beforeEach(() => {
  resetCaches();
  proxy = diditAuthProxy({ protect: ["/account"] }, ENV);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("starting a sign-in", () => {
  it("redirects to the hosted page with PKCE and keeps the verifier in an httpOnly cookie", async () => {
    replay();
    const response = await proxy(request("/auth/sign-in?redirect_url=%2Faccount%3Ftab%3Dagents"));
    const hosted = new URL(response.headers.get("location")!);

    expect(response.status).toBe(307);
    expect(`${hosted.origin}${hosted.pathname}`).toBe(`${FRONTEND_API}/sign-in/`);
    expect(hosted.searchParams.get("redirect_uri")).toBe(ENV.DIDIT_REDIRECT_URI);
    expect(hosted.searchParams.get("code_challenge_method")).toBe("S256");
    const state = hosted.searchParams.get("state")!;
    const cookie = response.cookies.get(`didit_tx.${state.slice(0, 16)}`)!;
    const [verifier, savedState, returnTo] = cookie.value.split(":");

    expect(savedState).toBe(state);
    expect(decodeURIComponent(returnTo)).toBe("/account?tab=agents");
    await expect(codeChallenge(verifier)).resolves.toBe(hosted.searchParams.get("code_challenge"));
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 600, secure: false });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("never returns to another site", async () => {
    replay();
    const response = await proxy(request("/auth/sign-up?redirect_url=https%3A%2F%2Fevil.example"));
    const state = new URL(response.headers.get("location")!).searchParams.get("state")!;

    expect(response.cookies.get(`didit_tx.${state.slice(0, 16)}`)!.value.split(":")[2]).toBe(encodeURIComponent("/"));
  });

  it("uses __Host- cookies and Secure over https", async () => {
    replay();
    const secure = diditAuthProxy({}, { DIDIT_PUBLISHABLE_KEY: KEYS.customDomain.publishableKey, DIDIT_REDIRECT_URI: "https://app.example.com/auth/callback" });
    const response = await secure(new NextRequest("https://app.example.com/auth/sign-in"));
    const state = new URL(response.headers.get("location")!).searchParams.get("state")!;

    expect(response.headers.get("location")).toMatch(/^https:\/\/auth\.example\.com\/sign-in\/\?/);
    expect(response.cookies.get(`__Host-didit_tx.${state.slice(0, 16)}`)).toMatchObject({ secure: true, httpOnly: true, path: "/" });
  });
});

describe("the callback", () => {
  async function started() {
    const start = await proxy(request("/auth/sign-in?redirect_url=%2Faccount"));
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const name = `didit_tx.${state.slice(0, 16)}`;

    return { state, name, value: start.cookies.get(name)!.value };
  }

  it("exchanges the code, stores the session in httpOnly cookies and returns to the page", async () => {
    replay();
    const { state, name, value } = await started();
    const { calls, remaining } = replay(
      { method: "POST", path: "token/", response: recorded.tokenIssued },
      { method: "GET", path: "session/", response: recorded.session }
    );
    const response = await proxy(
      request(`/auth/callback?code=the-code&state=${state}`, { cookies: { [name]: value }, headers: { "user-agent": "Browser/1.0" } })
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${APP}/account`);
    expect(calls[0].body).toMatchObject({ grant_type: "authorization_code", code: "the-code", redirect_uri: ENV.DIDIT_REDIRECT_URI });
    expect(calls[0].body!.code_verifier).toBe(value.split(":")[0]);
    expect(calls[0].headers.get("user-agent")).toBe("Browser/1.0");
    expect(response.cookies.get("didit_at")).toMatchObject({ value: issued.access_token, httpOnly: true, maxAge: 294, path: "/" });
    expect(response.cookies.get("didit_rt")).toMatchObject({ value: `${sessionEnd}.${issued.refresh_token}`, httpOnly: true });
    expect(response.cookies.get(name)).toMatchObject({ value: "", maxAge: 0 });
    expect(remaining()).toEqual([]);
  });

  it("ends the earlier session of this browser when someone signs in again", async () => {
    replay();
    const { state, name, value } = await started();
    const { calls } = replay(
      { method: "POST", path: "token/", response: recorded.tokenIssued },
      { method: "GET", path: "session/", response: recorded.session },
      { method: "DELETE", path: "session/", response: recorded.sessionEnded }
    );

    const response = await proxy(request(`/auth/callback?code=c&state=${state}`, { cookies: { [name]: value, didit_at: "previousAccessToken" } }));

    expect(calls[2].headers.get("authorization")).toBe("Bearer previousAccessToken");
    expect(response.cookies.get("didit_at")).toMatchObject({ value: issued.access_token });
  });

  it("stores the new session when Didit cannot end the earlier one", async () => {
    replay();
    const { state, name, value } = await started();
    replay(
      { method: "POST", path: "token/", response: recorded.tokenIssued },
      { method: "GET", path: "session/", response: recorded.session },
      { method: "DELETE", path: "session/", response: { status: 503, body: { error: "unavailable" } } }
    );
    const response = await proxy(
      request(`/auth/callback?code=c&state=${state}`, { cookies: { [name]: value, didit_at: "previousAccessToken" } })
    );

    expect(response.status).toBe(303);
    expect(response.cookies.get("didit_at")).toMatchObject({ value: issued.access_token });
    expect(response.cookies.get("didit_rt")).toMatchObject({ value: `${sessionEnd}.${issued.refresh_token}` });
  });

  it.each([
    ["a state with no transaction cookie", (state: string) => `/auth/callback?code=c&state=${state}`, false],
    ["a missing code", (state: string) => `/auth/callback?state=${state}`, true]
  ])("refuses %s without calling Didit", async (_, path, withCookie) => {
    replay();
    const { state, name, value } = await started();
    const response = await proxy(request(path(state), { cookies: withCookie ? { [name]: value } : {}, headers: { "accept-language": "es-ES" } }));

    expect(response.status).toBe(400);
    expect(response.cookies.get("didit_at")).toBeUndefined();
    await expect(response.text()).resolves.toContain("No se ha podido completar el inicio de sesión.");
  });

  it("refuses a code Didit rejects", async () => {
    replay();
    const { state, name, value } = await started();

    replay({ method: "POST", path: "token/", response: recorded.tokenInvalidGrant });
    const response = await proxy(request(`/auth/callback?code=spent&state=${state}`, { cookies: { [name]: value } }));

    expect(response.status).toBe(400);
    expect(response.cookies.get("didit_at")).toBeUndefined();
  });
});

describe("pages", () => {
  it("passes a public page through, with the requested path for auth.protect()", async () => {
    replay();
    const response = await proxy(request("/pricing?plan=pro", { headers: { "x-didit-auth-path": "/forged" } }));

    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("x-middleware-request-x-didit-auth-path")).toBe("/pricing?plan=pro");
  });

  it("sends a signed-out visitor of a protected path to sign in and back", async () => {
    replay();
    const response = await proxy(request("/account/agents?x=1"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${APP}/auth/sign-in?redirect_url=%2Faccount%2Fagents%3Fx%3D1`);
  });

  describe("comparing protected paths in their decoded form", () => {
    interface Case {
      protect: RouteMatcher;
      path: string;
      /** Whether 0.3.1 asked a signed-out visitor to sign in. */
      before: boolean;
      now: boolean;
      signInUrl?: string;
      nextConfig?: object;
    }

    const asks = async ({ protect, path, signInUrl, nextConfig }: Pick<Case, "protect" | "path" | "signInUrl" | "nextConfig">) => {
      const response = await diditAuthProxy({ protect, signInUrl }, ENV)(new NextRequest(`${APP}${path}`, { nextConfig }));

      if (response.headers.get("x-middleware-next") === "1") return false;
      expect(response.headers.get("location")).toContain("redirect_url=");
      return true;
    };
    const cases = (now: boolean, before: boolean, rows: [RouteMatcher, string, Partial<Case>?][]): Case[] =>
      rows.map(([protect, path, rest]) => ({ protect, path, before, now, ...rest }));

    const account = /^\/account(\/|$)/;
    const i18n = { locales: ["en", "es"], defaultLocale: "en" };

    // The only answers that differ from 0.3.1: another spelling of a protected path, and a path without a reading.
    const added = cases(true, false, [
      ["/account", "/%61ccount"],
      [account, "/%61ccount"],
      [["/other", /^\/account(\/|$)/g], "/%61ccount"],
      ["/account", "/acc%6Funt/agents"],
      ["/account", "/account%2Fagents"],
      [account, "/account%2fagents"],
      ["/account", "/%61ccount/100%2525"],
      ["/account/", "/%61ccount/agents"],
      ["/account/", "/account%2Fagents"],
      ["/es/account", "/%65s/account"],
      ["/account", "/%zz/account"],
      [account, "/docs/%ff"],
      ["/café", "/caf%C3%A9/menu"],
      ["/caf%C3%A9", "/caf%c3%a9/menu"],
      ["/caf%C3%A9/menu", "/c%61f%C3%A9%2Fmenu"],
      [/^\/caf%C3%A9\/menu/, "/c%61f%c3%a9%2Fmenu"],
      ["/symbols/%2F", "/symbols/%2f"],
      ["/%40team", "/%40te%61m"],
      [/^\/@team/, "/%40team"],
      [/^\/files\/\[x\]/, "/files/%5Bx%5D"],
      ["/account", "/base/%61ccount", { nextConfig: { basePath: "/base" } }],
      ["/account", "/es/%61ccount", { nextConfig: { i18n } }],
      ["/account", "/_next/data/build/es/%61ccount.json", { nextConfig: { i18n } }]
    ]);
    // The only answers that differ from 0.3.2: a protected path in other upper and lower case.
    const otherCase = cases(true, false, [
      ["/account", "/ACCOUNT"],
      ["/account", "/Account/agents"],
      ["/Account", "/account"],
      [["/other", "/account"], "/ACCOUNT"],
      ["/account", "/%41ccount"],
      ["/account", "/ACCOUNT%2Fagents"],
      ["/account/", "/ACCOUNT/agents"],
      ["/café", "/CAF%C3%89/menu"],
      ["/symbols/%2F", "/SYMBOLS/%2F"],
      ["/admin", "/Admin/pricing"],
      ["/admin", "/Admin/pricing", { signInUrl: "/Admin/login" }],
      ["/admin", "/ADMIN/login", { signInUrl: "/Admin/login" }],
      ["/account", "/base/ACCOUNT", { nextConfig: { basePath: "/base" } }],
      ["/account", "/es/ACCOUNT", { nextConfig: { i18n } }],
      ["/account", "/_next/data/build/es/ACCOUNT.json", { nextConfig: { i18n } }]
    ]);
    // The only answers that differ from 0.3.4: the prefetch data that a host keeps for a protected page.
    const pageData = cases(true, false, [
      ["/account", "/account.segments/account/__PAGE__.segment.rsc"],
      ["/account", "/account.segments/_tree.segment.rsc/"],
      ["/account", "/account.segments/account/__PAGE__.segment"],
      ["/account", "/account.prefetch.rsc"],
      ["/account", "/account.prefetch"],
      ["/account", "/account.rsc"],
      ["/account", "/account%2Ersc"],
      ["/account", "/account%2Eprefetch%2Ersc"],
      ["/account", "/%61ccount.segments/x.segment.rsc"],
      ["/account", "/account%2Esegments%2Fx%2Esegment%2Ersc"],
      ["/account", "/ACCOUNT.segments/x.segment.rsc"],
      ["/docs/members", "/docs/members.segments/x.segment.rsc"],
      ["/caf%C3%A9", "/caf%C3%A9.segments/x.segment.rsc"],
      ["/café", "/caf%C3%A9.segments/x.segment.rsc"],
      ["/notes.segments/a", "/notes.segments/a.segments/x.segment.rsc"],
      ["/notes.segments/a", "/notes.segments/a.segments/notes.segments/a.segment.rsc"],
      [/^\/notes\.segments\/a$/, "/notes.segments/a.segments/notes.segments/a.segment"],
      ["/account", "/account.segments/a.segments/x.segment.rsc"],
      ["/account.segment", "/account.segment.rsc"],
      [/^\/account\.prefetch$/, "/account.prefetch.rsc"],
      ["/account", "/base/account.segments/x.segment.rsc", { nextConfig: { basePath: "/base" } }],
      [account, "/account.segments/account/__PAGE__.segment.rsc"],
      [account, "/account.prefetch.rsc"],
      [/^\/account(\/|$)/g, "/account%2Esegments/x.segment.rsc"],
      [/^\/$/, "/index.segments/_tree.segment.rsc"],
      [/^\/$/, "/index.rsc"],
      [/^\/$/, "/index.prefetch.rsc"],
      [/^\/$/, "/INDEX.prefetch.rsc"],
      [/^\/index$/, "/index/index.rsc"],
      [/^\/index$/i, "/INDEX/INDEX.rsc"],
      [/^\/Index\/Private$/, "/INDEX/Index/Private.rsc"],
      ["/index/private", "/%49ndex/index/private.rsc"],
      ["/index/private", "/index/INDEX/private.segments/_tree.segment.rsc"],
      ["/index/private", "/index/index/private.segments/_tree.segment.rsc"]
    ]);
    // The only answers that differ from 0.3.5: a page whose own name can end like the address of data.
    const everyDataAddress = cases(true, false, [
      ["/account", "/account.rsc.rsc"],
      ["/account", "/account.rsc.segments/account/__PAGE__.segment.rsc"],
      ["/account", "/account.rsc.segments/account/__PAGE__.segment"],
      ["/account", "/ACCOUNT.RSC.segments/x.segment.rsc"],
      ["/account", "/account%2Ersc.segments/x.segment.rsc"],
      ["/account", "/account.prefetch.rsc.segments/x.segment.rsc"],
      ["/account", "/account.rsc.rsc.rsc"],
      ["/users/one", "/users/one.rsc.segments/users/$d$id/__PAGE__.segment.rsc"],
      [/^\/account$/, "/account.rsc.segments/account/__PAGE__.segment.rsc"],
      [/^\/$/, "/index.rsc.segments/_tree.segment.rsc"],
      [/^\/$/, "/index/.rsc"],
      [/^\/$/, "/INDEX/.rsc"]
    ]);
    const stillProtected = cases(true, true, [
      // An expression for one exact page that allows a slash at the end, as the README asks.
      [/^\/account\/?$/, "/account/.rsc"],
      // What an address holds counts too, so a page whose own name looks like prefetch data stays protected.
      ["/account.segments", "/account.segments/x.segment"],
      ["/account", "/account/agents.segments/x.segment.rsc"],
      ["/", "/index.segments/_tree.segment.rsc"],
      ["/account", "/account"],
      ["/account", "/account/"],
      ["/account", "/account/agents"],
      ["/account/", "/account/"],
      ["/account/", "/account/agents"],
      [account, "/account/agents"],
      ["/symbols/%2F", "/symbols/%2F"],
      [/^\/caf%C3%A9/, "/café/menu"],
      [/^\/(?!sesión|sesi%C3%B3n)/, "/%61ccount"]
    ]);
    const stillPublic = cases(false, false, [
      ["/account", "/pricing.rsc.segments/account/__PAGE__.segment.rsc"],
      ["/account", "/accounts.rsc.rsc"],
      ["/account", `/pricing${".rsc".repeat(20)}`],
      [/^\/(?!docs)/, "/docs.rsc.segments/docs/__PAGE__.segment.rsc"],
      [/^\/$/, "/index"],
      [/^\/$/, "/%69ndex"],
      [/^\/$/, "/index/index.rsc"],
      [/^\/index\/private$/, "/INDEX/Index/Private.rsc"],
      ["/index/private", "/index/index/private"],
      ["/private", "/index/private.rsc"],
      ["/account", "/accounts.segments/x.segment.rsc"],
      ["/account", "/pricing.segments/account/__PAGE__.segment.rsc"],
      ["/account/", "/account.segments/account/__PAGE__.segment.rsc"],
      ["/account", "/account.segments/readme"],
      ["/account", "/account.txt"],
      [/^\/(?!docs)/, "/docs.segments/docs/__PAGE__.segment.rsc"],
      [/^\/(?!sesi%C3%B3n)/, "/sesi%C3%B3n.segments/x.segment.rsc"],
      ["/account", "/"],
      ["/account", "/accounts"],
      ["/account", "/docs/account"],
      ["/account", "/%61ccounts"],
      ["/account", "/docs/100%25"],
      ["/account", "/account%20/x"],
      ["/account/", "/account"],
      ["/account/", "/%61ccount"],
      ["/symbols/%2F", "/symbols/plus"],
      ["/symbols/%2F", "/symbols/%70lus"],
      // Next.js decodes once: these are other pages, and it answers `//account` with a redirect to `/account`.
      ["/account", "/%2561ccount"],
      ["/account", "//account"],
      ["/account", "/x%2F..%2Faccount"],
      ["/account", "/ACCOUNTS"],
      ["/account/", "/ACCOUNT"],
      ["/symbols/%2F", "/SYMBOLS/plus"],
      // An expression keeps its own flags.
      [account, "/ACCOUNT"],
      [account, "/%41CCOUNT"],
      [/^\/(?!Docs)/, "/Docs/a"],
      // What an expression leaves out stays public in the spelling a browser sends.
      [/^\/(?!docs)/, "/docs/a"],
      [/^\/(?!docs)/, "/docs/a%2Fb"],
      [/^\/(?!docs\/$)/, "/docs/"],
      [/^\/(?!@public)/, "/@public/a%2Fb"],
      [/^\/(?!files\/\[)/, "/files/[x]"],
      [/^\/(?!sesi%C3%B3n)/, "/sesión"],
      [/^\/(?!sesión|sesi%C3%B3n)/, "/sesión/ayuda"],
      [/^\/(?!sesión|sesi%C3%B3n)/, "/sesi%C3%B3n"],
      [[], "/%zz"],
      // The page signed-out visitors are sent to.
      ["/account/", "/account?redirect_url=%2F", { signInUrl: "/account" }],
      ["/admin", "/Admin/login?redirect_url=%2F", { signInUrl: "/Admin/login" }],
      ["/admin", "/Admin/login/", { signInUrl: "/Admin/login" }],
      ["/account/", "/Account?redirect_url=%2F", { signInUrl: "/Account" }],
      ["/sesión", "/sesión", { signInUrl: "/sesión" }],
      ["/sesión", "/sesión/", { signInUrl: "/sesión" }],
      ["/sesión", "/base/sesión", { signInUrl: "/base/sesión", nextConfig: { basePath: "/base" } }],
      // A wrong sign-in URL matters only when somebody has to sign in.
      ["/account", "/pricing", { signInUrl: "http://localhost:port/login" }]
    ]);

    it.each([...added, ...otherCase, ...pageData, ...everyDataAddress, ...stillProtected, ...stillPublic])("$protect, $path: asked $before before, asks $now", async (entry) => {
      replay();
      await expect(asks(entry)).resolves.toBe(entry.now);
    });

    it("asks to sign in for an address with more names than a page can have", async () => {
      replay();
      await expect(asks({ protect: "/account", path: `/pricing${".rsc".repeat(200)}` })).resolves.toBe(true);
    });

    it("knows the sign-in page only at the app's own origin", async () => {
      replay();
      await expect(asks({ protect: "/sesión", path: "/sesión", signInUrl: "https://login.example.com/sesión" })).resolves.toBe(true);
    });

    it("reports a wrong sign-in URL when somebody has to sign in", async () => {
      replay();
      await expect(asks({ protect: "/account", path: "/account", signInUrl: "http://localhost:port/login" })).rejects.toThrow("Invalid URL");
    });

    it("lets a signed-in person through, and back to the address they asked for", async () => {
      replay({ method: "GET", path: "session/", response: recorded.session });
      const allowed = await proxy(request("/%61ccount", { cookies: signedIn }));

      expect(allowed.headers.get("x-middleware-next")).toBe("1");
      expect((await proxy(request("/%61ccount?x=1"))).headers.get("location")).toBe(`${APP}/auth/sign-in?redirect_url=%2F%2561ccount%3Fx%3D1`);
    });

    it("gives a function the request as it arrived", async () => {
      const protect = jest.fn(() => false);

      replay();
      await expect(asks({ protect, path: "/%61ccount" })).resolves.toBe(false);
      expect(protect).toHaveBeenCalledWith(expect.objectContaining({ nextUrl: expect.objectContaining({ pathname: "/%61ccount" }) }));
    });

    it("serves the SDK's own routes by their exact spelling only", async () => {
      replay();
      for (const path of ["/AUTH/sign-in", "/%61uth/sign-in", "/auth%2Fsign-in", "/%61uth/callback?code=a&state=b"]) {
        expect((await proxy(request(path))).headers.get("x-middleware-next")).toBe("1");
      }
    });
  });

  it("checks a protected page's session with Didit once, then reuses it", async () => {
    const { calls } = replay({ method: "GET", path: "session/", response: recorded.session });

    expect((await proxy(request("/account", { cookies: signedIn }))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(request("/account/security", { cookies: signedIn }))).headers.get("x-middleware-next")).toBe("1");
    expect(calls).toHaveLength(1);
  });

  it("refreshes an expired access token and hands the new cookies to the page", async () => {
    const { calls } = replay({ method: "POST", path: "token/", response: recorded.tokenRotated });
    const response = await proxy(request("/", { cookies: { ...expired, other: "kept" } }));

    expect(calls[0].body).toEqual({ grant_type: "refresh_token", refresh_token: issued.refresh_token });
    expect(response.cookies.get("didit_at")!.value).toBe(rotated.access_token);
    expect(response.cookies.get("didit_rt")!.value).toBe(`${sessionEnd}.${rotated.refresh_token}`);
    expect(response.headers.get("x-middleware-request-cookie")).toBe(
      `other=kept; didit_at=${rotated.access_token}; didit_rt=${sessionEnd}.${rotated.refresh_token}`
    );
  });

  it("spends a refresh token once when parallel requests need it", async () => {
    const { calls } = replay({ method: "POST", path: "token/", response: recorded.tokenRotated });
    const responses = await Promise.all([
      proxy(request("/", { cookies: expired })),
      proxy(request("/pricing", { cookies: expired })),
      proxy(request("/about", { cookies: expired }))
    ]);

    expect(calls).toHaveLength(1);
    responses.forEach((response) => expect(response.cookies.get("didit_at")!.value).toBe(rotated.access_token));
    // A request that left the browser with the old token a moment later gets the same tokens.
    expect((await proxy(request("/late", { cookies: expired }))).cookies.get("didit_at")!.value).toBe(rotated.access_token);
    expect(calls).toHaveLength(1);
  });

  it("clears the cookies and asks to sign in when the session is over", async () => {
    replay({ method: "POST", path: "token/", response: recorded.tokenInvalidGrant });
    const response = await proxy(request("/account", { cookies: expired }));

    expect(response.status).toBe(307);
    expect(response.cookies.get("didit_at")).toMatchObject({ value: "", maxAge: 0 });
    expect(response.cookies.get("didit_rt")).toMatchObject({ value: "", maxAge: 0 });
  });

  it("refreshes when Didit no longer accepts the access token", async () => {
    replay(
      { method: "GET", path: "session/", response: recorded.sessionInvalid },
      { method: "POST", path: "token/", response: recorded.tokenRotated },
      { method: "GET", path: "session/", response: recorded.session }
    );
    const response = await proxy(request("/account", { cookies: signedIn }));

    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.cookies.get("didit_at")!.value).toBe(rotated.access_token);
  });

  it("keeps a page that refreshes or clears the session out of shared caches", async () => {
    replay({ method: "POST", path: "token/", response: recorded.tokenRotated });
    const refreshed = await proxy(request("/pricing", { cookies: expired }));

    replay({ method: "POST", path: "token/", response: recorded.tokenInvalidGrant });
    const cleared = await proxy(request("/pricing", { cookies: expired }));

    replay(
      { method: "GET", path: "session/", response: recorded.sessionInvalid },
      { method: "POST", path: "token/", response: recorded.tokenRotated },
      { method: "GET", path: "session/", response: recorded.session }
    );
    const rejected = await proxy(request("/account", { cookies: signedIn }));

    for (const response of [refreshed, cleared, rejected]) {
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.cookies.get("didit_at")).toBeDefined();
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });

  it("leaves the caching of a page whose session is unchanged to the page", async () => {
    replay();
    const anonymous = await proxy(request("/pricing"));

    replay({ method: "GET", path: "session/", response: recorded.session });
    const signedInPage = await proxy(request("/account", { cookies: signedIn }));

    for (const response of [anonymous, signedInPage]) {
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(response.headers.get("cache-control")).toBeNull();
    }
  });

  it("keeps public pages up when Didit cannot be reached, and fails protected ones", async () => {
    replay({ method: "POST", path: "token/", response: { status: 503, body: { detail: "unavailable" } } });
    expect((await proxy(request("/", { cookies: expired }))).headers.get("x-middleware-next")).toBe("1");

    replay({ method: "POST", path: "token/", response: { status: 503, body: { detail: "unavailable" } } });
    await expect(proxy(request("/account", { cookies: expired }))).rejects.toMatchObject({ status: 503 });
  });
});

describe("the browser routes", () => {
  it("answers the session to this app's own client", async () => {
    replay({ method: "GET", path: "session/", response: recorded.session });
    const response = await proxy(request("/auth/session", { cookies: signedIn, headers: fromApp }));

    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toMatchObject({ session: { id: recorded.session.body.sid, user: { email: "person@example.com" } } });
  });

  it("refuses calls without the client header or from another site", async () => {
    replay();
    expect((await proxy(request("/auth/token", { cookies: signedIn }))).status).toBe(403);
    expect(
      (await proxy(request("/auth/token", { cookies: signedIn, headers: { "x-didit-auth": "fetch", "sec-fetch-site": "cross-site" } }))).status
    ).toBe(403);
    expect((await proxy(request("/auth/session", { method: "POST", headers: fromApp }))).status).toBe(405);
  });

  it("hands out the access token only for a valid session", async () => {
    replay({ method: "GET", path: "session/", response: recorded.session });
    await expect((await proxy(request("/auth/token", { cookies: signedIn, headers: fromApp }))).json()).resolves.toEqual({
      token: issued.access_token
    });
    resetCaches();
    replay({ method: "GET", path: "session/", response: recorded.sessionInvalid });
    expect((await proxy(request("/auth/token", { cookies: { didit_at: "revoked" }, headers: fromApp }))).status).toBe(401);
  });

  it("lists agent grants and revokes one for a same-origin caller", async () => {
    const { calls } = replay(
      { method: "GET", path: "session/", response: recorded.session },
      { method: "GET", path: "grants/?limit=100", response: recorded.grants },
      { method: "DELETE", path: `grants/${grantId}/`, response: recorded.grantRevoked }
    );
    const listed = await (await proxy(request("/auth/agents", { cookies: signedIn, headers: fromApp }))).json();

    expect(listed.agents.map((grant: { agentName: string }) => grant.agentName)).toEqual(["Agent One", "Agent Two"]);
    expect((await proxy(request(`/auth/agents/${grantId}`, { method: "DELETE", cookies: signedIn, headers: fromApp }))).status).toBe(204);
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual(["GET session/", "GET grants/?limit=100", `DELETE grants/${grantId}/`]);
  });

  it("refuses to revoke for another origin and reports an unknown grant", async () => {
    replay();
    const foreign = { ...fromApp, origin: "https://evil.example", "sec-fetch-site": "cross-site" };

    expect((await proxy(request(`/auth/agents/${grantId}`, { method: "DELETE", cookies: signedIn, headers: foreign }))).status).toBe(403);
    replay(
      { method: "GET", path: "session/", response: recorded.session },
      { method: "DELETE", path: "grants/00000000-0000-4000-8000-0000000000ff/", response: recorded.grantMissing }
    );
    const missing = await proxy(
      request("/auth/agents/00000000-0000-4000-8000-0000000000ff", { method: "DELETE", cookies: signedIn, headers: fromApp })
    );

    expect(missing.status).toBe(404);
  });
});

describe("signing out", () => {
  it("ends the session at Didit, clears the cookies and goes home", async () => {
    const { calls } = replay({ method: "DELETE", path: "session/", response: recorded.sessionEnded });
    const response = await proxy(request("/auth/sign-out", { method: "POST", cookies: signedIn, headers: { origin: APP } }));

    expect(calls[0].headers.get("authorization")).toBe(`Bearer ${issued.access_token}`);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${APP}/`);
    expect(response.cookies.get("didit_at")).toMatchObject({ value: "", maxAge: 0 });
    expect(response.cookies.get("didit_rt")).toMatchObject({ value: "", maxAge: 0 });
  });

  it("answers 204 to the browser client and refreshes first when only the refresh token is left", async () => {
    const { calls } = replay(
      { method: "POST", path: "token/", response: recorded.tokenRotated },
      { method: "DELETE", path: "session/", response: recorded.sessionEnded }
    );
    const response = await proxy(request("/auth/sign-out", { method: "POST", cookies: expired, headers: fromApp }));

    expect(response.status).toBe(204);
    expect(calls[1].headers.get("authorization")).toBe(`Bearer ${rotated.access_token}`);
  });

  it("refuses a sign-out posted from another site", async () => {
    const { calls } = replay();
    const response = await proxy(
      request("/auth/sign-out", { method: "POST", cookies: signedIn, headers: { origin: "https://evil.example" } })
    );

    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
    expect((await proxy(request("/auth/sign-out", { cookies: signedIn }))).status).toBe(405);
  });
});

describe("reauthentication identity binding", () => {
  it("answers the browser client that there is no session", async () => {
    const { calls } = replay();
    const response = await proxy(request("/auth/reauthenticate", { headers: fromApp }));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "signed_out" });
    expect(calls).toHaveLength(0);
  });

  it("sends a browser with no session on to the sign-in page and back to the page it asked for", async () => {
    const { calls } = replay();
    const response = await proxy(request("/auth/reauthenticate?redirect_url=%2Faccount%2Fsecurity%3Ftab%3Demail"));
    const signIn = new URL(response.headers.get("location")!);

    expect(response.status).toBe(307);
    expect(`${signIn.origin}${signIn.pathname}`).toBe(`${APP}/auth/sign-in`);
    expect(signIn.searchParams.get("redirect_url")).toBe("/account/security?tab=email");
    expect(calls).toHaveLength(0);
  });

  it("revokes a different identity's new session and preserves the original", async () => {
    replay({ method: "GET", path: "session/", response: recorded.session });
    const start = await proxy(request("/auth/reauthenticate", { cookies: signedIn }));
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const name = `didit_tx.${state.slice(0, 16)}`;
    // Exercise the comparison without inventing another runtime response.
    const parts = start.cookies.get(name)!.value.split(":");

    expect(decodeURIComponent(parts[3])).toBe(recorded.session.body.sub);
    parts[3] = "different-expected-identity";
    const { calls, remaining } = replay(
      { method: "POST", path: "token/", response: recorded.tokenIssued },
      { method: "GET", path: "session/", response: recorded.session },
      { method: "DELETE", path: "session/", response: recorded.sessionEnded }
    );
    const response = await proxy(request(`/auth/callback?code=c&state=${state}`, {
      cookies: { ...signedIn, [name]: parts.join(":") }
    }));

    expect(response.status).toBe(400);
    expect(response.cookies.get("didit_at")).toBeUndefined();
    expect(response.cookies.get(name)?.maxAge).toBe(0);
    expect(calls[2].headers.get("authorization")).toBe(`Bearer ${issued.access_token}`);
    expect(remaining()).toEqual([]);
  });
});

describe("step-up", () => {
  // POST step-up/ and GET step-up/{id}/ as Didit answered them, and what @didit-protocol/auth made of them.
  const check = coreFixture("step-up-check");
  const [notRequired, refused, opened] = check.exchanges.filter(
    ({ request }: { request: { method: string; path: string } }) => request.method === "POST" && request.path === "step-up/"
  );
  const [pending, passed] = check.exchanges.filter(({ request }: { request: { path: string } }) =>
    request.path === `step-up/${check.contact.id}/`
  );
  const { href: _returnedTo, ...approved } = check.outcome;
  const sent = { session: { method: "GET", path: "session/", response: recorded.session } };

  it("asks the application's rules with the person's token and the registered callback, and goes ahead when none applies", async () => {
    const { calls, remaining } = replay(sent.session, { method: "POST", path: "step-up/", response: notRequired.response });
    const response = await proxy(
      request("/auth/step-up", { method: "POST", cookies: signedIn, headers: fromApp, body: { ...notRequired.request.body, redirect_url: "/payouts" } })
    );

    await expect(response.json()).resolves.toEqual({ stepUp: check.payout });
    expect(calls[1].body).toEqual({ ...notRequired.request.body, return_to: ENV.DIDIT_REDIRECT_URI });
    expect(calls[1].headers.get("authorization")).toBe(`Bearer ${issued.access_token}`);
    expect(response.cookies.get("didit_su")).toBeUndefined();
    expect(remaining()).toEqual([]);
  });

  it("opens the identity check and remembers the page to bring the person back to", async () => {
    replay(sent.session, { method: "POST", path: "step-up/", response: opened.response });
    const response = await proxy(
      request("/auth/step-up", { method: "POST", cookies: signedIn, headers: fromApp, body: { action: "contact", redirect_url: "/account/security?tab=email" } })
    );

    await expect(response.json()).resolves.toEqual({ stepUp: check.contact, verificationUrl: check.verificationUrl });
    expect(response.cookies.get("didit_su")).toMatchObject({ value: "/account/security?tab=email", httpOnly: true, maxAge: 1800 });
  });

  it("brings the person back to their page from the callback, with only the step-up's id", async () => {
    const { calls } = replay();
    // Didit adds step_up and status=approved to the registered address, as it did to the recording's.
    const callback = `/auth/callback${new URL(check.returnUrl).search}`;
    const back = await proxy(request(callback, { cookies: { didit_su: "/account/security?tab=email" } }));

    expect(back.status).toBe(303);
    expect(back.headers.get("location")).toBe(`${APP}/account/security?tab=email&step_up=${check.contact.id}`);
    expect(back.cookies.get("didit_su")).toMatchObject({ value: "", maxAge: 0 });
    // Finished in another browser: the home page, still with the id to read.
    expect((await proxy(request(callback))).headers.get("location")).toBe(`${APP}/?step_up=${check.contact.id}`);
    expect((await proxy(request("/auth/callback?step_up=not-an-id&status=approved"))).headers.get("location")).toBe(`${APP}/`);
    expect(calls).toHaveLength(0);
  });

  it("reads the outcome from Didit's record, never from the address", async () => {
    const { calls } = replay(
      sent.session,
      { method: "GET", path: pending.request.path, response: pending.response },
      { method: "GET", path: passed.request.path, response: passed.response }
    );
    const read = () => proxy(request(`/auth/step-up/${check.contact.id}`, { cookies: signedIn, headers: fromApp }));

    // The recording's first read came from an address claiming approval before the check ran.
    await expect((await read()).json()).resolves.toEqual({ stepUp: check.forged });
    await expect((await read()).json()).resolves.toEqual({ stepUp: approved });
    expect(calls.map((call) => call.headers.get("authorization"))).toEqual(Array(3).fill(`Bearer ${issued.access_token}`));
  });

  it("only answers this app's signed-in pages, and reports what Didit refuses", async () => {
    const { calls } = replay();
    const foreign = { ...fromApp, origin: "https://evil.example", "sec-fetch-site": "cross-site" };

    expect((await proxy(request("/auth/step-up", { method: "POST", cookies: signedIn, headers: foreign, body: { action: "contact" } }))).status).toBe(403);
    expect((await proxy(request("/auth/step-up", { method: "POST", cookies: signedIn, body: { action: "contact" } }))).status).toBe(403);
    expect((await proxy(request(`/auth/step-up/${check.contact.id}`, { cookies: signedIn }))).status).toBe(403);
    expect((await proxy(request("/auth/step-up", { cookies: signedIn }))).status).toBe(405);
    expect((await proxy(request("/auth/step-up", { method: "POST", headers: fromApp, body: { action: "contact" } }))).status).toBe(401);
    expect(calls).toHaveLength(0);

    replay(sent.session, { method: "POST", path: "step-up/", response: refused.response });
    const response = await proxy(request("/auth/step-up", { method: "POST", cookies: signedIn, headers: fromApp, body: { action: "contact" } }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_request" });
  });
});

describe("completing a headless sign-in", () => {
  const exchange = (body: unknown, extra: { cookies?: Record<string, string>; headers?: Record<string, string> } = {}) =>
    request("/auth/exchange", { method: "POST", body, cookies: extra.cookies, headers: { ...fromApp, ...extra.headers } });

  it("exchanges the browser's code with its user agent, keeps the tokens in cookies and answers the session", async () => {
    const { calls, remaining } = replay(
      { method: "POST", path: "token/", response: recorded.tokenIssued },
      { method: "GET", path: "session/", response: recorded.session }
    );
    const response = await proxy(exchange({ code: "the-code", code_verifier: "the-verifier" }, { headers: { "user-agent": "Browser/1.0" } }));

    await expect(response.json()).resolves.toEqual({ session: recorded.session.body });
    expect(calls[0].body).toEqual({
      grant_type: "authorization_code",
      code: "the-code",
      code_verifier: "the-verifier",
      redirect_uri: ENV.DIDIT_REDIRECT_URI
    });
    expect(calls[0].headers.get("user-agent")).toBe("Browser/1.0");
    expect(response.cookies.get("didit_at")).toMatchObject({ value: issued.access_token, httpOnly: true, maxAge: 294, path: "/" });
    expect(response.cookies.get("didit_rt")).toMatchObject({ value: `${sessionEnd}.${issued.refresh_token}`, httpOnly: true });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(remaining()).toEqual([]);
  });

  it("ends the session this browser had before", async () => {
    const { calls } = replay(
      { method: "POST", path: "token/", response: recorded.tokenIssued },
      { method: "GET", path: "session/", response: recorded.session },
      { method: "DELETE", path: "session/", response: recorded.sessionEnded }
    );

    await proxy(exchange({ code: "c", code_verifier: "v" }, { cookies: { didit_at: "previousAccessToken" } }));
    expect(calls[2].headers.get("authorization")).toBe("Bearer previousAccessToken");
  });

  it("refuses another site, a malformed request and a code Didit rejects", async () => {
    const { calls } = replay();

    expect((await proxy(exchange({ code: "c", code_verifier: "v" }, { headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect((await proxy(request("/auth/exchange", { method: "POST", body: { code: "c", code_verifier: "v" } }))).status).toBe(403);
    expect((await proxy(exchange({ code: "c" }))).status).toBe(400);
    expect((await proxy(request("/auth/exchange", { headers: fromApp }))).status).toBe(405);
    expect(calls).toHaveLength(0);

    replay({ method: "POST", path: "token/", response: recorded.tokenInvalidGrant });
    const response = await proxy(exchange({ code: "spent", code_verifier: "v" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_grant" });
    expect(response.cookies.get("didit_at")).toBeUndefined();
  });
});
