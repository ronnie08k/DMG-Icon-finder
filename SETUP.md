# Setup: connecting the site to Supabase

The site now reads/writes practice data from a Supabase project instead of
having it baked into `index.html`. None of this works yet — it needs a
one-time setup that only you can do (I can't create accounts on your behalf).
Follow these steps in order.

## 1. Create the Supabase project

1. Go to [supabase.com](https://supabase.com) and create a free account/project.
2. Pick any project name and a strong database password (save it somewhere —
   you likely won't need it day-to-day, but it's the master password if you
   ever need direct database access).
3. Wait for the project to finish provisioning (a minute or two).

## 2. Run the schema

1. In your Supabase project, go to **SQL Editor → New query**.
2. Open `supabase/schema.sql` from this repo, paste its entire contents in,
   and click **Run**.
3. Open `supabase/migration.sql`, paste it into a **new** query, and click
   **Run**. This loads the 28 practices already live on the site today as
   pre-approved rows.
4. Sanity check: **Table Editor → practices** should show 28 rows, all with
   `status = approved`.

## 3. Create your own superuser account

1. Go to **Authentication → Users → Invite user**, enter your own email.
   You'll get an email with a link to set your password.
2. Back in **SQL Editor**, run (replacing the two placeholders — you can find
   your new user's id in **Authentication → Users**):
   ```sql
   insert into reps (id, display_name, email, role)
   values ('PASTE-YOUR-USER-ID-HERE', 'Your Name', 'your@email.com', 'superuser');
   ```
3. This is the **only** account you'll ever need to create this way — every
   other rep or superuser can be invited from inside `admin.html` once you're
   signed in as this first superuser.

## 4. Copy your API keys

In **Project Settings → API**, you'll need three values:
- **Project URL** (e.g. `https://xxxxx.supabase.co`)
- **anon / public key** — safe to use in browser-facing files
- **service_role key** — ⚠️ keep this secret, never put it in a file that
  gets committed to GitHub or served to a browser

## 5. Set the Vercel environment variables

In your Vercel project → **Settings → Environment Variables**, add:
- `SUPABASE_URL` = your Project URL
- `SUPABASE_SERVICE_ROLE_KEY` = your service_role key

These are used only by the server-side functions in `/api` and are never
exposed to visitors.

## 6. Fill in the public keys in the two HTML files

Open both `index.html` and `admin.html` in this repo and find this block near
the top of the `<script>` section:

```js
const SUPABASE_URL = 'YOUR_SUPABASE_URL';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';
```

Replace both placeholders with your real Project URL and anon key (the
*anon* key, not the service_role key — the anon key is safe to commit).

**Note for whoever regenerates `index.html` in future**: it's produced by a
local script (not committed to this repo) — if you regenerate it, re-paste
these two values back in afterwards, or update the script's placeholders.

## 7. Commit and push

Once steps 1–6 are done, commit the two edited HTML files and push to
`main`. Vercel will redeploy automatically.

## 8. Test it end-to-end

1. Visit `/register.html` on your live site and submit a test practice.
2. In Supabase's **Table Editor → practices**, confirm a new `pending` row
   appeared.
3. Visit `/admin.html`, sign in as your superuser account, find the test
   submission under the **Pending** tab, and click **Approve** (if it shows
   "no coordinates", click **Edit** first and use **"Look up coordinates
   from address"**).
4. Reload the public site (`/index.html`) and confirm the test practice now
   appears — no redeploy needed.
5. Delete the test practice from the **Approved** tab (superuser only) once
   you're satisfied it worked.

## Inviting more reps

Once you're signed in to `/admin.html` as a superuser, use the **Users** tab
— no further Supabase dashboard visits needed. Invited reps get an email
with a link to set their password.
