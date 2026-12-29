# @didit-protocol/auth-nextjs

Didit Authentication for the Next.js App Router: people sign up and in on your
Didit sign-in page, the session lives in httpOnly cookies, and server
components, route handlers and server actions read it with `auth()`.

Requires Next.js 15.5 or later and React 19.

## Install

```bash
npm install @didit-protocol/auth-nextjs
```

```bash
# .env.local
# Authentication > Developers in the Didit console.
DIDIT_PUBLISHABLE_KEY=pk_test_...
# Register this exact address as a redirect address of the application.
DIDIT_REDIRECT_URI=http://localhost:3000/auth/callback
```

The publishable key names your application's sign-in domain, its Frontend
API, so there is no other address to set. A key that is not a Didit key fails
at startup with `DiditAuthConfigError`.

## Set up

```ts
// proxy.ts (Next.js 16) or middleware.ts (Next.js 15)
import { diditAuthProxy } from "@didit-protocol/auth-nextjs/server";

export default diditAuthProxy({ protect: ["/account"] });

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
```

`protect` takes a path, a regular expression, a list of them, or a function. A
path covers everything below it; one that ends in a slash (`/account/`) covers
what is below it and not `/account` itself. Paths and regular expressions are
compared with the address as requested and in its decoded form, and an address
that cannot be decoded counts as protected.

- Write an accented path in a regular expression the way a browser sends it:
  `/^\/caf%C3%A9/`, not `/^\/café/`.
- A path also covers its other upper and lower case. A regular expression keeps
  its own flags, so give it the `i` flag: `/^\/account(\/|$)/i`.
- A `signInUrl` that differs from a protected path only in upper and lower case
  stays public in its exact spelling.
- A path and a regular expression also cover every data address of a page, such
  as `/account.segments/…` and `/account.prefetch.rsc`.
- Let a regular expression for one exact page allow a slash at the end:
  `/^\/account\/?$/`, not `/^\/account$/`.
- The proxy guards only the requests Next.js runs it for. Keep the `matcher`
  above: Next.js compares a `matcher`, and your `basePath`, in the exact case.

A function gets the request as it arrived, so decode the path before comparing
it, and protect a path that cannot be decoded. Compare the start of the path, as
here: prefetch data has the page's path with an ending such as `.segments/…`.

```ts
diditAuthProxy({
  protect: (request) => {
    try {
      return decodeURIComponent(request.nextUrl.pathname).toLowerCase().startsWith("/account");
    } catch {
      return true;
    }
  }
});
```

`protect` decides by the address alone. Also call `auth.protect()` in every page
and check `auth()` in every route handler and server action that reads or
changes private data, as below.

```tsx
// app/layout.tsx
import { DiditAuth } from "@didit-protocol/auth-nextjs";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DiditAuth>{children}</DiditAuth>
      </body>
    </html>
  );
}
```

```ts
// app/sign-in/page.tsx
export { SignIn as default } from "@didit-protocol/auth-nextjs";
```

`<SignUp />` works the same way on `app/sign-up/page.tsx`. Both open the hosted method chooser, where Create account starts registration,
and send someone already signed in straight on to `redirect_url`.

## Read the session on the server

```tsx
import { auth } from "@didit-protocol/auth-nextjs/server";

export default async function Account() {
  const session = await auth.protect(); // or: const { session, userId, getToken } = await auth();

  return <p>{session.user.email}</p>;
}
```

`auth()` checks the session with Didit, so a session revoked from the console
or from another device stops working within `DIDIT_SESSION_CACHE_SECONDS`
(default 30, set 0 to check every time). `auth.protect()` sends a signed-out
visitor to sign in and back to the page they asked for.

## Components and hooks

`<SignedIn>`, `<SignedOut>`, `<UserButton />`, `<ConnectedAgents />`, `useAuth()`
and `useUser()` are those of
[`@didit-protocol/auth-react`](../auth-react), re-exported. Under `<DiditAuth>`
they render signed in or out from the first server render. `useAuth().getToken()`
returns the person's short-lived access token for calling your own API.

## Step-up before sensitive actions

```tsx
const { stepUp, handleStepUpCallback } = useAuth();

const check = await stepUp({ action: "payout", amount: "900.00", currency: "USD" });
if (check.approved) await payOut(); // no rule asked for a check

// Otherwise the identity check opened. Back on this page, with ?step_up=<id>:
const outcome = await handleStepUpCallback();
if (outcome.approved) await payOut(outcome.id);
```

Didit returns the person to `DIDIT_REDIRECT_URI` and the proxy brings them back
to the page that asked, with only the step-up's id in the address. What runs
in a browser can be changed, so the server action reads the step-up again
before acting:

```ts
import { auth } from "@didit-protocol/auth-nextjs/server";

const check = await (await auth()).getStepUp(stepUpId); // null when signed out
// An approval covers what it was asked for: this payout, in this currency.
if (!check?.approved || check.amount !== amount || check.currency !== currency) {
  throw new Error("Step-up required");
}
```

Here `amount` and `currency` are the payout your server is about to make, with
two decimals (`"900.00"`). Accept each step-up id once: store it with the payout
and refuse it the next time. For a bank account or contact change, compare
`check.rule` with `"bank"` or `"contact"` (it is `"device"` when your rule for
new devices asked). When no rule asks for a check there is no id to read; if a
payout above some amount must always have one, let your server decide that too.

`useAuth().reauthenticate()` signs the person in again on the hosted page
instead, for actions that need a fresh session.

## Your own sign-in screens

`useAuth()` has the headless steps of `@didit-protocol/auth` (`password`,
`emailCode`, `phone`, `protection`, `mfa`), with the same results as in
[`@didit-protocol/auth-react`](../auth-react), including `protection_required`
when Didit's bot and risk protection asks for an emailed code or a passkey.
The steps run in the browser, straight to Didit, so its protection and rate
limits see the person rather than your server; the one-time code that ends
them goes to `/auth/exchange`, so the tokens only ever live in the cookies.
Add your app's origin (for example `http://localhost:3000`) to the
application's allowed origins in the Didit console. Passkeys only work on your
Didit sign-in domain.

## Routes

The proxy serves these routes; your app needs no route files for them.

| Route | Purpose |
| --- | --- |
| `GET /auth/sign-in`, `/auth/sign-up`, `/auth/reauthenticate` | Open the hosted page with PKCE. `redirect_url` (a path in your app) is where the person comes back to. |
| `GET` the path of `DIDIT_REDIRECT_URI` | Checks the state, exchanges the code and stores the session. Brings a person back from a step-up's check. |
| `POST /auth/sign-out` | Ends the session at Didit and clears the cookies. |
| `POST /auth/step-up`, `GET /auth/step-up/{id}` | Asks the application's step-up rules about an action, and reads a step-up's outcome. |
| `POST /auth/exchange` | Completes a headless sign-in: exchanges its one-time code and stores the session. |
| `GET /auth/session`, `GET /auth/token` | The session and the access token, for this app's own pages. |
| `GET /auth/agents`, `DELETE /auth/agents/{id}` | The person's agent grants, for `<ConnectedAgents />`. |

Every other request passes through. When the access token has expired the proxy
rotates the refresh token first, so pages render with a valid session.

## Security

- The access and refresh tokens are in `httpOnly`, `SameSite=Lax` cookies;
  over HTTPS they are `Secure` and `__Host-` prefixed.
- Each sign-in has its own PKCE verifier and state in a ten-minute cookie; the
  callback refuses a state it did not issue.
- `redirect_url` only accepts paths in your app.
- `sign-out`, step-up, the code exchange and agent revocation only accept
  requests from your own origin, and the JSON routes only answer this SDK's
  client.
- A refresh token is spent once per server process even when parallel requests
  need it: Didit ends a session whose refresh token is reused. Apps on several
  server instances can still race on a refresh at the same moment; the session
  then ends and the person signs in again.
- `http` is accepted for `localhost` only.

- Reauthentication requires an existing session and binds the callback to that
  same person. A different identity is refused and its new session is revoked.
  A browser that opens it with no session left is sent on to the sign-in page,
  so the person is never left looking at a JSON answer.
- A step-up's outcome is read from Didit with the person's session, never from
  the address it came back with.
- Sign-out reports an upstream failure and retains the browser session so the
  person can retry. It does not report success before revocation succeeds.
- Session and refresh caches are isolated by application origin. Cached sessions
  never outlive their expiry. Access tokens may be opaque or JWT-shaped;
  authorization still uses the runtime session endpoint, not unverified claims.

English, Spanish, French, German and Japanese copy follows `Accept-Language`.
Connected agents are paginated through the runtime API; optional publisher and
activity labels come from your own application, as described in the React package.
