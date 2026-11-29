# TestFlight requirements

Expo Go on a local network is enough to try persistent memory. A TestFlight build is a different product: a signed iOS app that cannot see Metro or `http://192.168.x.x:5001`.

## Must have before a TestFlight build

1. **HTTPS API.** Set `EXPO_PUBLIC_API_URL` to an `https://` origin at EAS/build time. Production builds reject HTTP and have no Metro fallback (`mobile/conversation/apiUrl.ts`). Host Flask (gunicorn, see `Procfile`) behind TLS. iOS App Transport Security will block cleartext HTTP.

2. **iOS bundle identifier.** `mobile/app.json` has no `ios.bundleIdentifier`. Add a unique id (for example `com.yourorg.lumo`) and register it in Apple Developer. TestFlight also needs an Apple Developer account, certificates, and a provisioning profile. There is no `eas.json` yet; add an EAS Build profile (or an Xcode archive) that includes `expo-secure-store` (already in plugins) and `expo-crypto` (in `package.json`).

3. **Server secrets.** Put `ANTHROPIC_API_KEY`, `SUPABASE_URL`, and `SUPABASE_KEY` on the server only. Do not bake them into the app. The mobile binary may only contain the public HTTPS API URL.

4. **Privacy policy.** App Store Review 5.1 needs a privacy policy URL. Disclose that Lumo stores lasting food preferences against a device-generated identifier in SecureStore, hashed on the server, with no login. Say that photos are sent to the API to answer the current question and are not stored as a photo library.

5. **Data deletion.** Apple expects a way to delete stored personal data. Ship (or document) a support path to wipe a `user_memory` row. The server keys rows by SHA-256 of the device token, so deletion needs the current device token or an operator process. Tokens are not rotated today; a lost phone keeps its row until that wipe.

## Strongly recommended before public testers

6. **API rate limiting.** `/api/chat` still answers without a Bearer token (web/anonymous). That is by design, but it is an LLM cost and abuse path. Add per-IP and per-token rate limits on the HTTPS origin before TestFlight traffic.

7. **Token security.** Keep sending `Authorization: Bearer` only over TLS. Do not log raw tokens, hashes in client logs, or Supabase keys. Production access logs often capture `Authorization`; treat them as secret. SecureStore holds the 256-bit token; Flask stores only the SHA-256 hex.

8. **Row Level Security.** Recreate `public.user_memory` from `supabase/migrations/20261126120000_user_memory.sql` on any new project. The live table was verified: RLS is on (`relrowsecurity = true`), `pg_policies` is empty, and table grants exist only for `postgres` and `service_role` (none for `anon` or `authenticated`). Flask uses the service role. Keep that posture on every new environment.

9. **Release checklist.** Confirm chat, image upload, recommendation cards, and recipes against the HTTPS API. Confirm a new TestFlight install creates one memory row, a second device does not see it, and an invalid Bearer still returns 401 without leaking the token.
