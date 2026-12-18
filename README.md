# South Laine Middle School · Website and SIS Portal

The website for South Laine Middle School (Laine ISD): the public school site plus the SIS Portal, where people sign in with Discord.

**Phase 1 (this version) includes:**
- **Discord sign-in.** Each person's portal position comes from their Discord roles.
- **Announcements and calendar,** both editable by staff.
- **Staff Directory** with Roblox avatars and bios.
- **Hiring:** open and closed positions, plus the full employment application and HR review.
- **Enrollment form** with seat caps, lottery alerts, a random lottery and a waitlist.
- **Audit log.**

**Coming next:**
- **Phase 2:** schedules, grades, attendance, referrals, student files, transcripts, reports and Discord DMs.
- **Phase 3:** the Roblox game connection.

---

## How it's built

| Part | What it is | Cost |
|---|---|---|
| `public/index.html` | The whole website (design, pages, portal screens) | — |
| `api/*.js` | Four small server functions on Vercel: `auth`, `public`, `submit`, `staff` | Free plan |
| Supabase | The database (`supabase/schema.sql`) | Free plan |
| Discord app | Sign-in with Discord | Free |

There's nothing to install and no build step. Vercel serves `public/` and runs `api/` as-is.

---

## One-time setup

You'll copy a few values into Vercel as you go. Keep them in a private note. **Never post the secrets anywhere public.**

### 1. Supabase (the database)

1. Go to **supabase.com**, then **New project**. Name it `south-laine` and save the database password somewhere safe.
2. When it's ready, open **SQL Editor**, then **New query**. Paste in everything from `supabase/schema.sql` and click **Run**.
3. Open **Project Settings → API Keys** and copy:
   - **Project URL** → this is `SUPABASE_URL`
   - **Secret key** (or the legacy `service_role` key) → this is `SUPABASE_SERVICE_KEY`. It gives full access to your data, so **only ever put it in Vercel**.

### 2. Discord (sign-in)

1. Go to **discord.com/developers/applications**, then **New Application**, and name it "Laine SIS".
2. Open **OAuth2** and copy the **Client ID** → `DISCORD_CLIENT_ID`. Click **Reset Secret** and copy it → `DISCORD_CLIENT_SECRET`.
3. Still in OAuth2, under **Redirects**, add: `https://YOUR-SITE.vercel.app/api/auth`. You'll get your real address in step 3; come back and fix this line then.
4. In the Discord app, turn on **User Settings → Advanced → Developer Mode**. Then:
   - Right-click your server icon → **Copy Server ID** → `DISCORD_GUILD_ID`
   - Right-click your own name → **Copy User ID** → `OWNER_DISCORD_IDS`. To add more owners, separate their IDs with commas.

### 3. Vercel (hosting)

1. Go to **vercel.com**, then **Add New → Project**, and import the `south-laine` GitHub repository.
2. Leave **Framework Preset** on **Other**. There is no build command.
3. Open **Environment Variables** and add:

| Name | Value |
|---|---|
| `SUPABASE_URL` | from step 1 |
| `SUPABASE_SERVICE_KEY` | from step 1 |
| `DISCORD_CLIENT_ID` | from step 2 |
| `DISCORD_CLIENT_SECRET` | from step 2 |
| `DISCORD_GUILD_ID` | your server ID |
| `OWNER_DISCORD_IDS` | your Discord user ID |
| `DISCORD_REDIRECT_URI` | `https://YOUR-SITE.vercel.app/api/auth` |
| `SESSION_SECRET` | any long random text, at least 32 characters (a password generator works) |

4. Click **Deploy**. When it finishes, Vercel shows your address, such as `south-laine.vercel.app`. Put the real address in `DISCORD_REDIRECT_URI` (Vercel → Settings → Environment Variables) and in the Discord **Redirects** list. Then go to **Deployments → ⋯ → Redeploy**.

### 4. Connect Discord roles to positions

1. Open your site, go to **SIS Portal**, and click **Continue with Discord**. You'll sign in as **Owner / Developer**.
2. Open the **Discord Roles** tab. For each Discord role, paste its role ID and pick the matching position. Copy a role ID by right-clicking the role in **Server Settings → Roles → Copy Role ID**.
3. Click **Save Roles**. Everyone gets their position the next time they sign in. Anyone without a mapped role is a **Visitor**, who can still fill out the enrollment form or apply for a job.

**Changing someone's position:** change their role in Discord. It updates the next time they sign in.

---

## Editing the site

**No code needed.** Staff do this in the SIS Portal:
- Announcements (News page)
- Calendar events
- Open and closed positions
- Enrollment caps
- Staff directory names, photos and bios

**Page text** lives in `public/index.html`:
- **Menu and page names:** search for `const MENU=`.
- **Most page text:** the `const TXT={` section, one entry per page (`'about-us'`, `faq`, `traditions`, …).
- **Courses:** `const CATALOG=`.
- **Positions and their duties:** `const POS=`. Positions are also listed in `lib/ranks.js`, and the two lists must stay the same.

Edit on GitHub (open the file, click the pencil, then **Commit changes**). Vercel updates the live site in about a minute.

Some pages still have placeholder text you'll want to write yourself: History milestones, Testimonials, Spirit Wear, Partner Universities, Contact (add your Discord invite and Roblox group links), and the Block Schedule times.

---

## Trying it on your own computer (optional)

You need Node.js 18 or newer. In the project folder:

```
npm run dev
```

Open `http://localhost:3000`. This uses a local file instead of Supabase. To sign in as any position without Discord, visit an address like:

```
http://localhost:3000/api/auth?a=dev&rank=principal
```

Other values you can use instead of `principal`: `visitor`, `student`, `instructor`, `coord-enroll`, `dir-affairs`, `owner`.

The pretend login only works on your own computer. It is switched off on Vercel.

---

## Security notes

- **Database:** row level security is on for every table with no public policies. Only the server functions, using the secret key, can read or write data.
- **Sessions:** stored in a signed, HttpOnly cookie. Each person's position is re-checked against the database on every request.
- **Permissions:** every staff action is checked on the server, not just hidden in the page. Requests from other websites are refused.
- **Forms:** the enrollment form and job application require Discord sign-in, so every form is tied to a real Discord account.
