# Rankbit Clerk setup and cutover

## Development

In the Clerk development instance, enable email sign-up and sign-in, require verification at sign-up, enable email verification codes and passwords, and enable Google social sign-in and sign-up. Keep account linking between Google and email password under Clerk's verified-email rules. Enable legal acceptance and configure your real terms and privacy URLs before the public cutover. In development Clerk can use its shared Google OAuth credentials. [Clerk Google connection setup](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google)

Use the ignored root `.env` for `VITE_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. Only the publishable key may use the `VITE_` prefix. The API accepts the frontend publishable key name in development when `CLERK_PUBLISHABLE_KEY` is omitted. Use a disposable MongoDB database on the existing MongoDB server or on a local development instance.

```powershell
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017'
$env:MONGODB_DB = 'rankbit_clerk_qa'
$env:FRONTEND_ORIGINS = 'http://127.0.0.1:5173'
$env:PORT = '3001'
node --env-file=.env backend/index.mjs
```

In a second shell, set `VITE_API_BASE_URL=http://127.0.0.1:3001` and run `npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort`. Use the same frontend origin in the browser and API allowed-origin list.

Test email verification and password recovery with a unique `+clerk_test` address and the development email code `424242`. Run `npm test` with `RANKBIT_TEST_MONGODB_URI` pointed at disposable MongoDB. Complete one Google OAuth sign-in with a dedicated Google QA account. [Clerk test email addresses](https://clerk.com/docs/guides/development/testing/test-emails-and-phones)

Run the Edge end-to-end check with the API and portal running locally. The check inserts a three-question fixture into the isolated QA database and creates a disposable Clerk identity.

```powershell
$env:RANKBIT_QA_SITE = 'http://127.0.0.1:5173'
$env:RANKBIT_QA_API = 'http://127.0.0.1:3001'
node --env-file=.env tests/clerk-auth.browser.mjs
```

## Existing students

Students create or sign in to a Clerk account with the same verified primary email. Rankbit asks for their previous Rankbit password before linking the Clerk identity. This uses the existing password hash only for proof of ownership. The API updates the existing user document atomically, removes its old password hash and keeps its MongoDB user ID. Attempts, reports, payments, bookmarks and entitlements stay associated with that ID. The same trial expiry remains in force.

If a student no longer knows the previous password, direct them to your existing Rankbit support channel. Keep the legacy record intact until support can confirm ownership using independent evidence established before cutover. A matching email, a new Clerk session or knowledge of public profile information alone is insufficient. Review any exceptional manual recovery with a second operator and record the evidence and existing MongoDB ID in your restricted support system. Students with an already linked account use Clerk's password reset flow.

## Production cutover

1. Configure the Clerk production instance with verified email, passwords, Google sign-in, real legal URLs, and the `/login` and `/signup` paths. Use your production Google OAuth credentials and Clerk's exact Google callback URI. Add the DNS records listed in Clerk's Domains screen, deploy the Clerk certificates, and allowlist the production portal and intended redirect URLs. Verify that Clerk is serving the correct portal domain before inviting students. [Deploy Clerk to production](https://clerk.com/docs/guides/development/deployment/production)
2. Add the `pk_live_` publishable key to Cloudflare Pages as `VITE_CLERK_PUBLISHABLE_KEY`. Put the matching `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in the restricted EC2 backend environment. Keep `FRONTEND_ORIGINS=https://app.rankbit.in` and the current Razorpay settings. API requests use Clerk session bearer tokens with this authorised party and legacy session cookies have no API access.
3. Back up the existing database and record both deployed revisions. On MongoDB databases created by the legacy application, a collection validator requires a password on all user documents. Use the existing MongoDB administrator to relax that single requirement before starting the new backend. No user records are changed by this command.

   ```js
   const validator = db.getCollectionInfos({ name: "users" })[0].options.validator;
   if (!Array.isArray(validator?.$jsonSchema?.required)) {
     throw new Error("Review the existing users validator before changing it.");
   }
   validator.$jsonSchema.required = validator.$jsonSchema.required.filter(
     (field) => field !== "password",
   );
   db.runCommand({ collMod: "users", validator });
   ```

4. Coordinate the API and Pages releases in a maintenance window after active timed assessments have finished. The new backend creates the unique partial index on `users.clerkUserId` on startup. Deploy the paired frontend and confirm health, logout, Google, email verification and recovery before reopening. Confirm that a representative legacy account retains the same internal ID and activity, and verify the legacy login, register and logout API endpoints return `410`. Leave the question data and existing student collections in place.
5. Keep both prior revisions until verification is complete. Before new sign-ins or account links, the paired application revisions can be rolled back together. Once students have registered or linked, retain their MongoDB records and Clerk links and use a forward repair. A legacy application rollback cannot sign in students whose old credentials have already been retired.
