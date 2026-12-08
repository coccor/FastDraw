# Sequence: signing in

## Request

Make a sequence diagram of how signing in works, from docs/login.md.

## Questions

1. Which component receives the browser when Keyrock sends it back after sign-in?
   Answer: gatehouse, at /oidc/return.
2. Where is the code_verifier kept while the person is signing in at Keyrock?
   Answer: in satchel, under the state value.
3. How long do the access token and the refresh token last?
   Answer: the access token 7 minutes, the refresh token 9 days.
4. What does the browser hold once sign-in is done?
   Answer: only the hx_ticket cookie; the tokens stay in satchel.
