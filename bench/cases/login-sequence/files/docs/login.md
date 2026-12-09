# Signing in to Atlas

Atlas is a single-page app (**atlas-web**) with a backend-for-frontend (**atlas-bff**). A small edge worker, **gatehouse**, handles the return from the identity provider. Identity comes from **Keyrock**, our OpenID Connect provider. Tokens never reach the browser.

1. The person clicks *Sign in*. atlas-web sends the browser to `atlas-bff /login`.
2. atlas-bff creates a random `code_verifier` and `state` and keeps the verifier in **satchel** (our session store) under the `state` value. It redirects the browser to `Keyrock /authorize` with the `code_challenge` (SHA-256 of the verifier), the `state`, and `gatehouse /oidc/return` as the redirect address.
3. The person signs in at Keyrock (password and passkey).
4. Keyrock redirects the browser to **gatehouse** at `/oidc/return` with a one-time `code` and the `state`.
5. gatehouse checks that `state` exists in satchel, then calls `atlas-bff /complete` with the `code` and `state`.
6. atlas-bff takes the verifier from satchel and calls `Keyrock /token` with the `code` and the `code_verifier`. Keyrock returns an access token (7 minutes) and a refresh token (9 days).
7. atlas-bff stores both tokens in satchel under a new session and returns the session id to gatehouse. gatehouse sets the `hx_ticket` cookie (HttpOnly, SameSite=Strict) on the browser and redirects it to atlas-web.

From then on atlas-web calls atlas-bff with the cookie. atlas-bff looks the session up in satchel, attaches the access token, and calls **atlas-api**. When the access token has expired, atlas-bff uses the refresh token at `Keyrock /token` first.
