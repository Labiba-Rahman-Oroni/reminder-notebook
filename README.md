# Reminder Notebook

A personal app for tasks, deadlines and reminders. It keeps a MacBook and an Android phone in sync, and it also works offline.

This project is built on [SmartDay](https://github.com/konporeba/smart-day), an open-source planner by Konrad Poręba. I am changing it step by step to fit how I study and work.

## What works now

These features come from SmartDay:

- Add, edit, finish and delete tasks
- Sign in with email and use the same tasks on a computer and a phone
- Save changes offline and send them when the internet is back
- Install the app on the home screen
- Reminders as notifications
- Calendar, habits, focus timer and progress pages

## What I am adding

- [x] New name in the app: Reminder Notebook
- [x] Protection against old offline changes replacing newer ones
- [ ] An "In progress" status, next to open and done
- [ ] Automatic reminders one day and five hours before every deadline
- [ ] Bangla dates, such as "২৮ ডিসেম্বর"
- [ ] Voice input in Bangla and English, with a check before saving

## Built with

React, TypeScript, Vite, Dexie (IndexedDB), Supabase and Cloudflare Workers.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone <address of this repository>
cd reminder-notebook
npm install
npm run dev
```

Open http://localhost:5199/?demo to try it with sample data and no account.

Run the tests with:

```bash
npm test
```

On Node 26, use `NODE_OPTIONS=--no-experimental-webstorage npm test`.

## Use your own database

1. Create a free project on [Supabase](https://supabase.com).
2. Put its address and **publishable** key in `.env`.
3. Use the same address in `public/_headers` and in `supabase/migrations/20261225203000_reminders.sql`.
4. Create the tables: `npx supabase link`, then `npx supabase db push --remote`.
5. Start the reminder service: `npx supabase functions deploy remind --use-api`.
6. Allow your email in the Supabase SQL editor: `insert into private.allowed_emails values ('you@example.com');`

Never put a `secret` or `service_role` key in this project. The publishable key is safe in the browser, because each person can only read their own rows.

## Put it online

```bash
npx wrangler login
npm run deploy
```

## Licence

MIT. The original work is copyright (c) 2026 Konrad Poręba, and that notice stays in [LICENSE](LICENSE). The Geist fonts have their own licence in `public/fonts/OFL.txt`.
