# EcoAlert

**Every absence, answered.** Teachers take attendance, parents hear about it at once, and can reply.

**[Live demo](https://nguyencaohoang011222-ch.github.io/EcoAlert/)**: open it in two windows, one as teacher and one as parent.

Built for the **evensonarisnord** hackathon. Themes: **Communication** and **Databases**.

## The problem

When a child does not arrive at school, the family often finds out hours later. EcoAlert turns taking attendance into an immediate conversation between the school and the parent.

## Features

- **Attendance in one tap:** Present, Late or Absent for each student, or the whole class at once.
- **Automatic alerts:** an absence or a late arrival reaches the parent in the same database transaction. Fixing a mistake sends a correction; tapping twice never alerts twice.
- **Two-way messages** with unread counts and read receipts, live without reloading.
- **Real accounts:** teachers sign up, create classes, add students, and invite each parent by email. Siblings share one invitation.
- **Attendance calendar** for parents, month by month.
- **Private by design:** a parent can only read the data of their own children. The database enforces it, not the page.
- Light and dark themes, phone and desktop layouts, keyboard and reduced-motion support.

## How it works

| Part | Technology |
|---|---|
| Database, sign-in, live updates | Supabase (Postgres, Auth, Realtime) |
| Interface | HTML, CSS and JavaScript, built with Vite |

There is no server of our own. The browser may only **read** tables, filtered by row level security. Every **write** goes through a Postgres function that checks who is calling, so a parent cannot mark attendance or forge an alert.

```text
supabase/schema.sql   tables, security rules and functions
supabase/accounts.sql teacher sign-up, class management and parent invitations
supabase/seed.sql     fictional demo data, also resets the demo
src/api.js            the only file that talks to Supabase
src/teacher.js        teacher page
src/parent.js         parent page
src/manage.js         dialog for classes, students and invitations
src/ui/, src/styles/  shared interface parts and design tokens
test/                 security and logic tests of the database
```

## Set up

Requires Node.js 22.13 or newer and a free [Supabase](https://supabase.com) project.

1. **Create the tables.** In the Supabase dashboard open *SQL Editor*, paste [supabase/schema.sql](supabase/schema.sql) and run it once, then do the same with [supabase/accounts.sql](supabase/accounts.sql). A project that already has the first one only needs the second; its data stays.
2. **Allow sign-up.** *Authentication → Sign In / Providers →* switch on *Allow new users to sign up*. Under *Email*, switch off *Confirm email*, unless you have connected your own SMTP server: Supabase's built-in mail only reaches members of your Supabase team.
3. **Create the demo accounts.** *Authentication → Users → Add user → Create new user*, with *Auto Confirm User* on. Use the password written in [src/config.js](src/config.js).
   - `teacher@ecoalert.test`
   - `marie@ecoalert.test`
   - `david@ecoalert.test`
4. **Add the demo data.** Run [supabase/seed.sql](supabase/seed.sql) in the *SQL Editor*. Run it again whenever you want a fresh demo: it first deletes what belongs to the demo accounts and leaves real accounts alone.
5. **Connect the app.** Copy the *Project URL* and the *publishable key* into [src/config.js](src/config.js). Both are safe to publish. Never put a secret or `service_role` key there.
6. **Run it.**

```bash
npm install
npm run dev     # http://localhost:3100
```

Open the page in two windows, one as teacher and one as parent. Each window keeps its own account.

```bash
npm test        # runs schema.sql on an in-memory Postgres and checks the security rules
npm run build   # static site in dist/, ready for any static host
```

## Invitations

1. The teacher opens *Students and parents*, and enters the student's name and the parent's name and email address.
2. *Email invite* opens a ready-written message in the teacher's own mail program; *Copy link* is for any other app. EcoAlert sends no email itself.
3. The parent opens the link and signs up with that address. A parent who already has an account uses its password, and the child appears next to the others.

Joining takes both the secret code and the matching address, and a code works once. Try it with a deployed site: a link made on `localhost` only opens on your own computer.

## Limitations

- The demo accounts are public, so anyone can change the demo data or their password. They cannot manage classes, so that no real address ends up in them.
- Anyone can sign up as a teacher, but only sees the classes they created and the parents they invited.
- Without *Confirm email*, nobody checks that an address belongs to the person signing up. The invitation code is what protects the children's data. There is no password reset yet.
- Alerts appear in EcoAlert, not in the parent's mailbox.

## Credits

The design tokens and some interaction details are adapted from Muse, an earlier project by the same author. EcoAlert itself was developed with the help of Claude Code.
