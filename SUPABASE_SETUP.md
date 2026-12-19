# Supabase and GitHub Pages setup

## Supabase

The multiplayer schema is installed in the configured Supabase project. Its four public tables have row-level security enabled, the signup profile trigger is present, and match/chat Realtime is enabled.

For a different Supabase project:

1. In its **SQL Editor**, paste in `supabase-schema.sql` and run it.
2. In **Authentication → Providers**, enable Email sign-in.
3. In **Authentication → URL Configuration**, set the production site URL and add it to the redirect allow-list after GitHub Pages publishes the site.
4. `supabase-client.js` contains only the browser publishable key. Never put a `service_role` key in browser code.

## GitHub Pages

You can publish it from GitHub in the browser:

1. Sign in at [github.com](https://github.com) yourself; do not send your password or a token in chat.
2. Open [the PawnLy repository](https://github.com/andreysimone-byte/PawnLy). On its empty-repository page, choose **uploading an existing file**.
3. Upload `index.html`, `script.js`, `style.css`, `supabase-client.js`, `supabase-schema.sql`, and `SUPABASE_SETUP.md` from this folder.
4. Choose **Add file → Create new file**. Name it `.github/workflows/deploy-pages.yml`, then copy the contents from this folder's `.github/workflows/deploy-pages.yml`.
5. Commit the files to the `main` branch.
6. In **Settings → Pages**, choose **GitHub Actions** as the source. Then open **Actions** and wait for **Deploy Pawnly to GitHub Pages** to finish successfully.
7. The site URL should be `https://andreysimone-byte.github.io/PawnLy/`. Add that URL to Supabase **Authentication → URL Configuration** as the site URL and an allowed redirect URL.

The workflow publishes only the four browser files (`index.html`, `script.js`, `style.css`, and `supabase-client.js`); it leaves the setup SQL and guide out of the website artifact.

The browser publishable key is intentionally public. Database access is restricted by the row-level security policies in `supabase-schema.sql`. The site URL is not live until the repository is created and the workflow has completed.
