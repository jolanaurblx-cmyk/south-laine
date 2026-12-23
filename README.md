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
- **Discipline and records:** referrals (warnings, detentions and suspensions), plus notes and schedule changes that go to the Executive Director for review.
- **Student support:** advising meeting requests and the nurse's office log.
- **Files and reports:** student files, transcripts and closing a term. Reports are sent as Discord DMs: grade, attendance, discipline, academic history, academic standing (Honor Roll and At Risk), operations, enrollment, student support, hiring and staffing reports, plus warning, detention and suspension notices.
- **Enrollment notifications:** applicants get a Discord DM from the Laine SIS bot when their form is received, enters the lottery, or is accepted, declined (with an optional reason) or waitlisted. Enrollment can be opened or closed, with an optional News post and a post in a Discord channel.
- **Students and Terms** (Directional Team: Executive Director, Associate Director, Directors and Owners): edit a student's Roblox username, Roblox user ID, character name or grade; remove a student and all their records; rename the current or past terms; remove a closed term from transcripts.
- **Banking** (Reports → Banking; Executive Director, Associate Director, Directors and Owners): record Robux payments (paychecks, bonuses, event prizes) for one person or many at once. Each person gets a Discord payment notice saying whether it was a real group payout or roleplay pay. Includes a payment ledger with voiding, statements, a Banking Report, and **My Payments** for each person. Setup: run `supabase/banking.sql`.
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

### 4. Positions come from the Roblox group

Portal positions come from ranks in the **South Laine MS Roblox group** (599067331). Set up Roblox sign-in (step 8) first, then:

1. Open your site, go to **SIS Portal**, and click **Continue with Roblox**. As the group's owner, you sign in as **Owner / Developer**.
2. The portal's positions match the group's roles, and the rank table comes filled in: 255 Executive Director, 254 Associate Director, 253 Director of Campus Operations, 252 Director of Institutional Affairs, 251 Director of Campus Life, 250 Coordinator of Enrollment and Onboarding, 249 Coordinator of Campus Activities, 248 Coordinator of Student Support, 247 Senior Academic Advisor, 246 Academic Advisor, 245 Instructor, 244 Office Manager, 243 Instructional Aide. Rank 1 (Member, Student, Community Member) has no position. To change it, open **Roblox Group Ranks** (under Owner tools), change any row and click **Save Group Ranks**. Everyone's position updates right away.
3. To change someone's position later, change their rank in the Roblox group. The portal re-checks it every time they sign in.

- Anyone whose group rank has no position is a **Visitor**. Visitors can still fill out the enrollment form or apply for a job.
- Enrolled students are **Students** even without a group rank.
- **Owners:** the group's owner, plus anyone listed in `OWNER_DISCORD_IDS` or `OWNER_ROBLOX_IDS` (Roblox user IDs, separated by commas). Other rank-255 members are Executive Directors.
- **The Executive Director has the same access as an Owner** (every tool, Roblox Group Ranks, Game Connection, sample data) but keeps the Executive Director title. Only an Owner can make someone else an Owner.
- **Certifications:** on **Staff and Positions → Certifications**, staff managers (Director of Institutional Affairs, Office Manager, Associate and Executive Directors, Owners) choose a staff member and check their certifications and teams (Standard Response Protocol, Special Education, Needs, Alternative Education Response, Behavior Intervention, Counseling, First Aid, Teaching, School Emergency Response Team, Crisis Response Team, Engagement Team). They show when someone opens the staff member's bio (Read Bio) in the Staff Directory.
- **Hidden Owner accounts:** Owner accounts without a staff role in the Roblox group (shown as Owner / Developer) don't appear in the public Staff Directory. Owners who hold a group role, such as Executive Director, appear under that title.
- **Added faculty:** the Executive Director can give someone a staff position by Roblox username under **Staff and Positions → Add Faculty**. It works even before they have a group rank, takes priority over their group rank, and can be removed there. Nobody can change an Owner's position this way.

**Discord is optional.** People can sign in with Discord or connect it from **Overview → Connect Discord**. That lets the Laine SIS bot send them reports, enrollment updates, meeting invitations and payment notices. Discord roles don't change anyone's position. Someone who signs in with Discord needs to link their Roblox account to get a position.

### 5. Add the Phase 2 tables
In Supabase, open **SQL Editor → New query**, paste everything from `supabase/phase2.sql`, and click **Run**. It's safe to run more than once.

### 6. Assign teachers
In the portal, open **Courses and Teachers** (Executive Director, Associate Director or Director of Campus Operations) and pick a teacher for each course, and a substitute if you want one. Anyone on staff can be picked: Instructors, Substitutes or other faculty. Teachers and substitutes only see the classes assigned to them. Staff appear in the list after they sign in once. To give someone the Substitute position, add a Substitute rank to the Roblox group and match it to **Substitute** on the **Roblox Group Ranks** page.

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
4. Group ranks → positions are set on the **Roblox Group Ranks** page (see step 4).

**Sign in with Roblox** is the main way to sign in:
- **Anyone** can sign in with Roblox. Their position comes from their group rank.
- **Students who enrolled in the game** sign in with the same Roblox account and see their classes.
- **Discord:** someone who signs in with Discord links their Roblox account under **Overview → Link Roblox Account**. Someone who signs in with Roblox can connect Discord under **Overview → Connect Discord**. Either way, the two become one account. Everything they had (student record, payments, meetings, courses they teach) moves with it.
- **Roblox-only accounts** don't get Discord messages until they connect Discord. They still see everything in the portal.

### 9. Sample caseload (optional)
On the **Roblox Group Ranks** page (Owner only), click **Load Sample Caseload**. It adds 16 fictional students with schedules, grades, attendance, referrals, advising meetings, nurse visits and a transfer transcript, plus sample job and enrollment applications. Every sample username starts with `sample_`. While they're loaded, sample students count toward enrollment caps. Click **Remove Sample Data** before real students enroll. It deletes only sample records.


### 10. Assignments and Laine Learn
1. In Supabase, open **SQL Editor → New query**, paste all of `supabase/assignments.sql`, and click **Run**.
2. Do the same with `supabase/learn.sql`.

**Laine Learn** (`/learn`) is South Laine's learning system, laid out like Blackboard. Everyone signs in with the same Roblox or Discord account as the SIS Portal. Assignments and grading live here now; the SIS Portal's **Laine Learn** tab links to it.

- **Pages:** Institution Page (welcome, due soon, announcements, school news), Activity, Courses (cards or list, with search), Calendar (due dates and school events) and Grades.
- **Who sees which courses:**
  - **Teachers and substitutes:** the courses they're assigned in **Courses and Teachers**. They can edit and grade them. The Executive Director and Owners can edit every course.
  - **Students:** the courses on their schedule.
  - **Directors and anyone with Student Records:** every course, read-only.
- **In a course:**
  - **Content:** folders, documents, links and assignments, each of which can be hidden from students, reordered or moved.
  - **Announcements:** can also be sent to students on Discord.
  - **Discussions:** threads with replies. Teachers can close or delete them.
  - **Gradebook:** select a cell to read the submission, score it, leave feedback, send the grade on Discord, or return the work for resubmission. You can also set a course grade by hand.
  - **Attendance:** take attendance for a class day. It's the same record as the SIS Portal and the Roblox check-in.
  - **Roster:** a printable roster report, plus a CSV download, with grades, attendance, missing work and seats.
  - **Seating Chart:** drag students to seats, or tap a student and then a seat. Fill A–Z, Shuffle and Clear are also there.
  - **Students:** they submit text or a link, and see their grades, feedback and attendance.
- **Grades everywhere:** scores feed the same course grades shown in the SIS Portal, reports and Roblox.
- **Old assignments:** assignments made before Laine Learn show under "Assignments from the SIS gradebook" until a teacher adds them to Content.

### 10a. Referral types
In Supabase, open **SQL Editor → New query**, paste all of `supabase/referrals.sql`, and click **Run**. This adds the new referral types and Office Referral tracking.

- **Teacher referrals** (anyone whose position can file referrals): Verbal Warning, Student Conference, Guardian Contact, Seat Change, Loss of Privilege, Detention and Office Referral.
- **Administrative referrals** (Executive Director, Associate Director, Directors and the Coordinator of Student Support): Administrative Warning, Restorative Conference, Behavior Contract, Removal from Activities and In-School Suspension. **Out-of-School Suspension** is Executive Director only.
- **Guidance Referral** (anyone who files referrals): refers a student to the guidance team for counseling or academic advising. It isn't a discipline referral and doesn't count in discipline totals. It stays **Open** until someone on the guidance team (Coordinator of Student Support, academic advisors, the Associate or Executive Director) records a follow-up: met with student, check-ins scheduled, guardian contacted, referred to administration (this opens an Office Referral), or no further action. Academic Advisors can now open the Referrals page.
- **Office Referrals** send the student to administration. They stay **Open** on the Referrals page, and show as a card on the administrator's Overview, until an administrator picks the outcome. The outcome is filed as its own referral.
- **Discord messages** (from the Laine SIS bot, to staff with Discord connected):
  - **Office Referral filed:** administrators (Executive Director, Associate Director, Directors, Coordinator of Student Support) are asked to review it.
  - **Guidance Referral filed:** counselors (Coordinator of Student Support and academic advisors) are asked to follow up. If there are none, it goes to the Executive and Associate Directors.
  - **Behavior Contract, Removal from Activities, In-School or Out-of-School Suspension:** the student's teachers and substitutes get a heads-up.
  - **Office or Guidance Referral resolved:** the staff member who filed it gets the outcome.
  - Nobody is messaged about a referral they filed themselves.
  - Only people who **connected Discord** get messages. Staff who sign in with Roblox only can connect it under **Overview → Connect Discord**. After filing or resolving a referral, the portal says who was messaged, who hasn't connected Discord, and any Discord error.
  - **Overview → Discord Messages → Send Me a Test Message** checks that the bot can reach you. The bot needs `DISCORD_BOT_TOKEN` in Vercel, and it can only message people who are in the Laine ISD Discord server and allow direct messages from server members.
- **Reports:** the Discipline Report counts teacher and administrative referrals. **Referral Notice** sends the student a notice for any referral on file.
- **In Roblox,** the staff panel lists only the types that staff member can file. Re-paste both Roblox scripts from GitHub to get the new list.

### 10a-2b. Keeping ranks in step with the Roblox group
Positions are re-checked against the Roblox group automatically: whenever someone signs in, and every 10 minutes while staff use the portal. **Re-check All Ranks Now** on Roblox Group Ranks does it right away.

Roblox now only lists a group's members to apps with an **Open Cloud API key**. Without the key, the portal still re-checks everyone who has signed in at least once. With it, it also finds staff who have never signed in and adds them to staff lists. To set it up:
1. create.roblox.com → Open Cloud → API Keys → Create API Key (pick the group first if the group should own the key).
2. Add the **groups** API system with **group:read**. Under Accepted IP Addresses add `0.0.0.0/0`. No expiration.
3. In Vercel → Settings → Environment Variables, add `ROBLOX_API_KEY` with the key, then redeploy. Never share the key.

### 10a-3. #careers posts (Now Hiring)
The bot can post a South Laine "Now Hiring" embed in your Discord **#careers** channel. It lists the open positions by team, the hours and an **Apply Now** button that goes to the Careers page.
1. In Discord, give the Laine SIS bot **View Channel**, **Send Messages** and **Embed Links** in #careers.
2. Turn on Developer Mode, right-click #careers and choose **Copy Channel ID**.
3. In the SIS Portal, open **Positions**, paste the ID under **Post in #careers** and click Save.
- **Post automatically when a position opens** (on by default): opening one position posts "Now Hiring: *position*" with that position pinned at the top. Closing a position never posts.
- **Post Open Positions** posts the full list anytime, with an optional note at the top.
- Every post is recorded under Reports sent.

### 10a-2. Academic programs
South Laine has three academic programs: **Honors**, **Special Education** and **Alternative Education**. Nothing needs to be set up.
- **Enrollment form** (website and Roblox): applicants can ask to be considered for any of the programs.
- **Enrollment tab:** staff see what was requested and choose the placement before accepting. The welcome message names the program.
- **Student Records:** the Executive Director and staff with access to Student Records, Students and Terms or Enrollment can change a student's programs anytime.
- **Where programs show:** the student's Overview, and in Laine Learn on the gradebook, roster, roster report and CSV, so teachers know who needs accommodations or advanced work.

### 10b. Banking
In Supabase, open **SQL Editor → New query**, paste all of `supabase/banking.sql`, and click **Run**. Banking is under **Reports → Banking**.

Recording a payment does **not** move any Robux. For a real payout, send it first in Creator Hub (your group → **Revenue → Payouts**). Then record it as a **Group payout**. Use **Roleplay pay** for pretend money in the roleplay. The notice tells the person which one it is.

### 10c. Meetings
In Supabase, open **SQL Editor → New query**, paste all of `supabase/meetings.sql`, and click **Run**. Meetings are in the portal under **General → Meetings**.

### 11. Roblox game connection
The game and the SIS Portal talk through a private **game key**. With it connected:
- **Classroom check-in:** students check in at their classroom door. Attendance is marked Present, or Tardy if they arrive more than 2 minutes after the period starts.
- **My SIS panel** (button or **J**): each student's classes, grades, assignments, scores, feedback and advising meetings.
- **Enrollment:** players who aren't students yet can fill out the enrollment form in the game. It follows the same caps, lottery and open/closed rules as the website, and players see their form's status in the panel. In-game applicants have no Discord account on file, so they get their updates in the game. Once they link the same Roblox account in the portal (**Overview → Link Roblox Account**), their record connects to their portal account.
- **Advising kiosk:** students request an advising meeting in the game. When they join, they're reminded about scheduled meetings.
- **Staff panel** (button or **K**): staff who linked their Roblox account in the portal can file warnings and detentions. Only the Executive Director can give suspensions.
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
