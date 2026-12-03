# Rankbit student portal

A standalone React and TypeScript development workspace for JEE Main preparation.

## Run locally

Use Node 24 and npm. On Windows PowerShell, use `npm.cmd` if the execution policy blocks the npm script shim.

```sh
npm ci
npm run dev
npm test
npm run build
```

Open the printed localhost address. Choose **Explore with demo account** for immediate access, or create a local mock account and activate its 24-hour trial. Google sign-in, password reset and checkout are simulated. Entered passwords are discarded.

A representative end-to-end flow starts in **Previous-year papers**. Choose a paper and exam mode, answer or flag questions, reload to recover the session, then submit and open the report. From the report you can bookmark questions and reattempt the paper. The same engine supports chapter practice, custom tests and revision.

## Local question bank

The default development server reads the supplied files from `data/data_final/<year>/` and the matching images from `data/assets/images/`. Converted WebP files may also be stored directly in `data/assets/` as `<hash>.webp` or `<number>_<hash>.webp`. The development server resolves them by hash and serves them as WebP even when a paper still references a PNG. The catalogue loads the paper, chapter and question indexes. It requests question and solution content as needed. Restart the local server after replacing the files or answer keys so the index rebuilds. Existing attempts preserve their original results. Reattempt a test to evaluate the new keys.

The local exam uses a 180-minute timer and includes every supplied question in the selected paper. The durations, inferred session groupings and scoring do not represent official paper rules. Question marks come from the supplied records. Responses pending review or without usable keys can be saved and reviewed. They are excluded from marks and accuracy. The portal uses numeric alternatives where explicitly supplied and leaves ambiguous multiple-answer grading pending. Accuracy divides correct responses by graded answers. Practice time sums question time for submitted practice sessions.

The local data middleware applies the four verified decisions in `server/verified-grading.json` to matching question identities. `/__rankbit/grading-holds` exports the live hold list. Run `node scripts/grading-audit.mjs` to regenerate the before-and-after files in `grading-audit/`. Pass the reviewed data_final directory and the remaining-records JSON as the first two arguments to verify an exact ID and mode match.

The local data middleware is for trusted development on localhost. The raw files and images are outside Vite's public folder. Source chapter and syllabus labels remain provisional. Choices, prompts and explanations can render sanitized HTML, SVG equations and the local diagrams.

## Browser tests

With the default server running, use `node tests/local-bank.browser.mjs` to test the supplied bank in Microsoft Edge. For the isolated fixture suite, start `npm run dev -- --mode mock --port 5174`, set `RANKBIT_TEST_URL` to that server, and run `node tests/portal.browser.mjs`.

## Deployment and backend integration

Cloudflare Pages uses `npm run build`, output from `dist`, and SPA routing through `public/_redirects`. The intended production domain is `app.rankbit.in`. The standard production build shows an unavailable screen until production services are connected. A bundled fixture preview is available via `npm run build -- --mode mock --outDir .rankbit-mock-build` and `npm run preview -- --outDir .rankbit-mock-build`.

`.env.example` documents the future Vite API base URL. Proposed API namespaces and initial service contracts are in `src/services/contracts.ts`. Production still requires authenticated sessions, persistent student records, verified papers and marking rules, server-authoritative submissions and results, entitlements, and verified payments. Limit access to keys and explanations to authorized review requests. Enable the target countdown when the examination date is verified.
