# Supabase and GitHub Pages setup

## Supabase

Pawnly requires a signed-in Supabase Email account before the game can be used. Passwords are handled by Supabase Auth and are never stored in the public profile table or browser app data. Profile rows and game history are readable only by their owner through row-level security. Signed-in users can search exact usernames and see limited identity details for friends and match opponents; match and chat rows remain restricted to match participants. Log out on shared devices.

For a different Supabase project:

1. In its **SQL Editor**, paste in `supabase-schema.sql` and run it. This includes the private account-history table and profile-search functions.
2. In **Authentication → Providers**, enable Email sign-in.
3. In **Authentication → URL Configuration**, set the production site URL and add it to the redirect allow-list after GitHub Pages publishes the site.
4. On an existing project that already has the multiplayer schema, run `supabase-account-privacy-migration.sql` to restrict profile reads and enable private account history.
5. `supabase-client.js` contains only the browser publishable key. Never put a `service_role` key in browser code.

If Email confirmation is enabled, new accounts must confirm the message sent to their email before logging in. Confirmation links always return to `https://andreysimone-byte.github.io/PawnLy/`, including when the app is being tested locally. Add that exact URL to Supabase's redirect allow-list. The account form can resend the message for unconfirmed accounts.

The profile displays wins, losses, draws, and rating. **Account history** records recent games in a separate owner-only table. Friends and friend requests are available from the account profile and the Friends navigation item.

## GitHub Pages

You can publish it from GitHub in the browser:

1. Sign in at [github.com](https://github.com) yourself; do not send your password or a token in chat.
2. Open [the PawnLy repository](https://github.com/andreysimone-byte/PawnLy). On its empty-repository page, choose **uploading an existing file**.
3. Upload `index.html`, `script.js`, `style.css`, `supabase-client.js`, `supabase-schema.sql`, `supabase-account-privacy-migration.sql`, and `SUPABASE_SETUP.md` from this folder.
4. Choose **Add file → Create new file**. Name it `.github/workflows/deploy-pages.yml`, then copy the contents from this folder's `.github/workflows/deploy-pages.yml`.
5. Commit the files to the `main` branch.
6. In **Settings → Pages**, choose **GitHub Actions** as the source. Then open **Actions** and wait for **Deploy Pawnly to GitHub Pages** to finish successfully.
7. The site URL should be `https://andreysimone-byte.github.io/PawnLy/`. Add that URL to Supabase **Authentication → URL Configuration** as the site URL and an allowed redirect URL.

The workflow publishes only the four browser files (`index.html`, `script.js`, `style.css`, and `supabase-client.js`); it leaves the setup SQL and guide out of the website artifact.

The browser publishable key is intentionally public. Database access is restricted by the row-level security policies in `supabase-schema.sql`. The site URL is not live until the repository is created and the workflow has completed.
