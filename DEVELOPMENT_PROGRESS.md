# Development progress

Last updated: 1 January 2027

## Done

| Feature | Main files | Checked with |
| --- | --- | --- |
| Name changed to Reminder Notebook | `index.html`, `vite.config.ts`, pages in `src/` | Browser |
| Old offline changes cannot replace newer ones (tasks) | `src/lib/sync.ts`, `src/components/conflicts.tsx`, `20261231010000_safe_task_edits.sql` | Tests, practice database |
| Voice in Bangla and English | `src/lib/understand.ts`, `src/lib/voice.ts`, `src/components/voice.tsx` | Tests, simulated speech |
| Speech: course codes and subjects spelt right, small talk left out of names, Chrome's other guesses used | `src/lib/understand.ts`, `src/lib/speech.ts` | Tests, simulated speech |
| A free AI on Cloudflare reads what was said; the rules check it and take over without it | `server/understand.ts`, `src/lib/reader.ts` | Tests, browser with a made-up AI answer |
| Cloudflare listens instead of Chrome, with a switch and Chrome as the way back | `server/hear.ts`, `src/lib/ear.ts` | Tests, browser with a made-up recording and answer |
| Automatic reminders 1 day and 5 hours before | `src/lib/reminders.ts`, `server/remind.ts` | Tests |
| To do, In progress, Done | `src/lib/tasks.ts`, `src/components/task-detail.tsx`, `20261231020000_in_progress.sql` | Tests, practice database, browser |
| Paid AI parts are off and hidden | `src/lib/ai.ts` | Tests, browser |
| A large Speak button on the laptop too | `src/app.tsx`, `src/styles.css` | Browser |
| Pastel look: cream, lilac and mauve, Poppins letters, new icon colours; light all day unless changed in Settings | `src/styles.css`, `src/lib/appearance.ts`, `public/` | Tests, browser |
| A private diary, encrypted on the device with its own password and a recovery code; typing only | `src/lib/diary-lock.ts`, `src/lib/diary.ts`, `src/views/diary.tsx`, `20261231030000_diary.sql` | Tests, practice database, browser with sample data |

## Still to check on the real devices

- [ ] The diary: make it on the Mac, open it on the phone with the same password
- [ ] A task added on the phone appears on the Mac
- [ ] A reminder arrives on the Samsung S21 while the app is closed
- [ ] Voice with a real microphone hears the words right (it works, but words were misheard on 2026-12-31)
- [ ] The real Cloudflare models: whether they take Bangla, and whether they hear better than Chrome
- [ ] Changing one task on both devices while one is offline shows the question

## Still to do

- [ ] Speaking into the diary, with speech turned into text on the device itself. The Speak window sends the sound to Cloudflare or Google, so the diary must not use it
- [ ] Look at the 7 security warnings that `npm install` shows
- [ ] Protect lists, habits and settings against old offline changes too

## Good to know

- Nobody can open the diary without its password or recovery code. The server sees only when an entry was made and changed, and about how long it is.
- Cloudflare gives 10,000 free units a day. A minute of listening takes about 473, and reading a sentence about 15. When they are used up, the app goes on with Chrome and the rules until 6 in the morning in Dhaka.
- Supabase pauses a free project after about a week with little use. Reminders stop until it is resumed.
- The tests run on made-up data and a practice database, not on the live one.
