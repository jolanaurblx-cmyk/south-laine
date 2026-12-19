# South Laine Middle School · Website and SIS Portal

The website for South Laine Middle School (Laine ISD): the public school site plus the SIS Portal, where people sign in with Discord.

**Phase 1 (this version) includes:**
- **Discord sign-in.** Each person's portal position comes from their Discord roles.
- **Announcements and calendar,** both editable by staff.
- **Staff Directory** with Roblox avatars and bios.
- **Hiring:** open and closed positions, plus the full employment application and HR review.
- **Enrollment form** with seat caps, lottery alerts, a random lottery and a waitlist.
- **Audit log.**

**Phase 2 adds:**
- **Classes:** schedules, a gradebook and attendance by date. Each course has a teacher and an optional substitute, who can be any staff member. They only see the courses assigned to them.
- **Discipline and records:** referrals (warnings, detentions and suspensions), plus notes and schedule changes that go to the Principal for review.
- **Student support:** advising meeting requests and the nurse's office log.
- **Files and reports:** student files, transcripts and closing a term. Reports are sent as Discord DMs: grade, attendance, discipline, academic history, academic standing (Honor Roll and At Risk), operations, enrollment, student support, hiring and staffing reports, plus warning, detention and suspension notices.
- **Enrollment notifications:** applicants get a Discord DM from the Laine SIS bot when their form is received, enters the lottery, or is accepted, declined (with an optional reason) or waitlisted. Enrollment can be opened or closed, with an optional News post and a post in a Discord channel.
- **Students and Terms** (Directional Team: Principal, Directors and Owners): edit a student's Roblox username, Roblox user ID, character name or grade; remove a student and all their records; rename the current or past terms; remove a closed term from transcripts.
- **Banking** (Reports → Banking; Principal, Directors and Owners): record Robux payments (paychecks, bonuses, event prizes) for one person or many at once. Each person gets a Discord payment notice saying whether it was a real group payout or roleplay pay. Includes a payment ledger with voiding, statements, a Banking Report, and **My Payments** for each person. Setup: run `supabase/banking.sql`.
- **Meetings:** staff schedule meetings with students or other staff (date, time in Central, length, place, notes). Invitations go out as Discord DMs. Invitees accept or decline in the portal, and rescheduling or cancelling notifies everyone. Meetings also show on the dashboard and in the in-game SIS panel. Setup: run `supabase/meetings.sql`.
- **Simpler portal:** a slim header, a grouped sidebar that folds open and closed with icons and "needs attention" counts, a Sections menu on phones, an Overview dashboard, and **Jump to…** search (press `/`).
- **Sample caseload:** an Owner can load 16 fictional students, with full records and sample applications, to try things out, then remove them in one click.
- **Student portal:** each student's own schedule, grades, attendance and advising.
- **Roblox verification:** optional Roblox account linking, with positions checked against the South Laine MS Roblox group.

**Assignments and the game connection:**
- **Assignments:** anyone teaching or substituting a course can post assignments and score each student, with a status (Graded, Late, Missing or Excused) and feedback. Course grades update from assignment points.
- **Phase 3, the Roblox game connection:** classroom check-in, a student SIS panel, an advising kiosk, in-game referrals for staff, and a news board (setup step 11).

---

## How it's built

| Part | What it is | Cost |
|---|---|---|
| `public/index.html` | The whole website (design, pages, portal screens) | — |
| `api/*.js` | Five small server functions on Vercel: `auth`, `public`, `submit`, `staff`, `school` | Free plan |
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

## Phase 2 setup

### 5. Add the Phase 2 tables
In Supabase, open **SQL Editor → New query**, paste everything from `supabase/phase2.sql`, and click **Run**. It's safe to run more than once.

### 6. Assign teachers
In the portal, open **Courses and Teachers** (Principal or Director of Campus Operations) and pick a teacher for each course, and a substitute if you want one. Anyone on staff can be picked: Instructors, Substitutes or other faculty. Teachers and substitutes only see the classes assigned to them. Staff appear in the list after they sign in once. If you use Discord roles for positions, add a Substitute role in **Roles and Group**.

### 7. Discord bot, for sending reports and notices as DMs
1. In the Discord Developer Portal, open **Laine SIS → Bot**. Click **Reset Token** and copy it into Vercel as `DISCORD_BOT_TOKEN`.
2. Open **OAuth2 → URL Generator**. Tick the **bot** scope; no permissions are needed. Open the link it makes and add the bot to your server.
3. Redeploy in Vercel.

Discord only delivers a DM if the person shares your server with the bot and allows messages from server members. When a message can't be delivered, the Reports tab tells you.

**Enrollment announcements (optional):** to have the bot post "Enrollment is Open/Closed" in a channel, open that channel's settings in Discord. Under **Permissions**, add the Laine SIS bot with **View Channel** and **Send Messages**. Then copy the channel ID (Developer Mode → right-click the channel → Copy Channel ID) and save it in the portal under **Enrollment**.

### 8. Roblox group verification (optional)
1. Go to the **Roblox Creator Dashboard → Credentials → OAuth 2.0 Apps** and create an app called "Laine SIS".
   - Redirect URL: `https://YOUR-SITE.vercel.app/api/auth`
   - Scopes: `openid` and `profile`
   - Add your site's Terms and Privacy pages (`/#terms` and `/#privacy`) if asked.
   - Check the dashboard for any review requirements.
2. Copy the app's values into Vercel:
   - `ROBLOX_CLIENT_ID` and `ROBLOX_CLIENT_SECRET`
   - `ROBLOX_REDIRECT_URI` (the same address as above)
   - `ROBLOX_GROUP_ID` (optional; it defaults to 599067331, South Laine MS)
3. Redeploy.
4. In the portal, open **Roles and Group** and match each group role to a position. Then choose how positions are verified:
   - **Discord roles only** (the default)
   - **Roblox group only**
   - **Both must agree:** when someone's Discord role and group rank point to different positions, the lower one wins.
5. Everyone links their Roblox account from the portal's **Overview → Link Roblox Account**. Group ranks are re-checked every time they sign in.

**Before you switch to "Roblox group only" or "Both":** make sure your staff have linked their Roblox accounts. Otherwise they'll be Visitors until they do. Owners listed in `OWNER_DISCORD_IDS` always keep full access.


**Sign in with Roblox:** once the Roblox OAuth app is set up, the sign-in page also shows **Continue with Roblox**. It uses the same app and redirect URL, so there's nothing extra to set up.
- **Staff who linked their Roblox account** under **Overview → Link Roblox Account** can sign in with Roblox from then on. Their position is checked the same way as with Discord.
- **Students who enrolled in the game** can sign in with the same Roblox account, without Discord.
- **People who haven't linked:** with **Roblox group only**, they can sign in, and their position comes from their group rank. With **Discord roles only** or **Both must agree**, they're asked to sign in with Discord once and link Roblox first.
- **Roblox-only accounts** can't receive Discord messages, such as reports, enrollment updates or meeting invitations. If they later sign in with Discord and link the same Roblox account, the two accounts merge.
- **Owners** are always set by Discord ID (`OWNER_DISCORD_IDS`).
### 9. Sample caseload (optional)
In **Roles and Group** (Owner only), click **Load Sample Caseload**. It adds 16 fictional students with schedules, grades, attendance, referrals, advising meetings, nurse visits and a transfer transcript, plus sample job and enrollment applications. Every sample username starts with `sample_`. While they're loaded, sample students count toward enrollment caps. Click **Remove Sample Data** before real students enroll. It deletes only sample records.


### 10. Assignments
In Supabase, open **SQL Editor → New query**, paste all of `supabase/assignments.sql`, and click **Run**. Teachers then use the portal's **Assignments** tab, and students use **My Assignments**.

### 10b. Banking
In Supabase, open **SQL Editor → New query**, paste all of `supabase/banking.sql`, and click **Run**. Banking is under **Reports → Banking**.

Recording a payment does **not** move any Robux. For a real payout, send it first in Creator Hub (your group → **Revenue → Payouts**). Then record it as a **Group payout**. Use **Roleplay pay** for pretend money in the roleplay. The notice tells the person which one it is.

### 10c. Meetings
In Supabase, open **SQL Editor → New query**, paste all of `supabase/meetings.sql`, and click **Run**. Meetings are in the portal under **General → Meetings**.

### 11. Roblox game connection (Phase 3)
The game and the SIS Portal talk through a private **game key**. With it connected:
- **Classroom check-in:** students check in at their classroom door. Attendance is marked Present, or Tardy if they arrive more than 2 minutes after the period starts.
- **My SIS panel** (button or **J**): each student's classes, grades, assignments, scores, feedback and advising meetings.
- **Enrollment:** players who aren't students yet can fill out the enrollment form in the game. It follows the same caps, lottery and open/closed rules as the website, and players see their form's status in the panel. In-game applicants have no Discord account on file, so they get their updates in the game. Once they link the same Roblox account in the portal (**Overview → Link Roblox Account**), their record connects to their portal account.
- **Advising kiosk:** students request an advising meeting in the game. When they join, they're reminded about scheduled meetings.
- **Staff panel** (button or **K**): staff who linked their Roblox account in the portal can file warnings and detentions. Only the Principal can give suspensions.
- **News board:** shows the latest announcements from the News page.

**Setup**
1. **Make a game key.** Use a password manager to create a long random password (at least 24 characters). In Vercel, add it as `SIS_GAME_KEY`, then redeploy.
2. **Store the same key in Roblox.** Open Creator Hub, go to your experience, then **Secrets → Create Secret**.
   - Name: `SIS_GAME_KEY`
   - Secret: the same value
   - Domain: your site's address without `https://`, for example `south-laine.vercel.app`
3. **Allow web requests.** In Studio, open **Game Settings → Security** and turn on **Allow HTTP Requests**.
4. **Add the scripts** from the `roblox/` folder:
   - `SISServer.server.lua` → a **Script** in **ServerScriptService**. Change `API_URL` at the top to `https://YOUR-SITE/api/game`.
   - `SISClient.client.lua` → a **LocalScript** in **StarterPlayer → StarterPlayerScripts**.
   - If you added the older Assignments scripts, delete them.
5. **Tag parts** with the Tag Editor (**View → Tag Editor**):
   - **Classroom doors:** tag a part `SISClassroom`. Then in Properties, add a string **attribute** named `Course` with the exact course name, for example `Pre-Algebra` or `English Language Arts (7th)`. Students get a **Check In** prompt there.
   - **Advising kiosk:** tag a part `SISAdvisingKiosk`.
   - **Enrollment kiosk (optional):** tag a part `SISEnrollKiosk`. Players who aren't students can also enroll from the My SIS panel (J).
   - **News board:** tag a flat part `SISNewsBoard`. The news shows on its **Front** face.
6. **Publish, then test in a live server or Team Test.** Roblox secrets don't work in a local Play test. To try check-ins outside class hours, turn on **Testing mode** in the portal under **Game Connection** (Owner). Turn it off before real classes start.

**Notes**
- **Matching players:** students are matched by the Roblox user ID or username on their enrollment, or by the Roblox account linked to their portal sign-in. Staff are recognized only through a Roblox account they linked in the portal (**Overview → Link Roblox Account**).
- **Text filtering:** what players type (advising details, referral reasons) goes through Roblox's text filter before it's sent to the portal.
- **The bell schedule** (Central time) is in `lib/bell.js`. Check-in opens 3 minutes before each period.
- **Game Connection page** (Owner): shows whether the key is set, when the game last connected, and recent in-game activity.
- **Never share the game key.** If it leaks, make a new one and update it in both Vercel and Roblox.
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
- **Courses:** `const CATALOG=` in `public/index.html`. This list also exists in `lib/courses.js`, and the two must stay the same.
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
