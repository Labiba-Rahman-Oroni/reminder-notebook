# Development progress

Last updated: 31 December 2026

## Done

| Feature | Main files | Checked with |
| --- | --- | --- |
| Name changed to Reminder Notebook | `index.html`, `vite.config.ts`, pages in `src/` | Browser |
| Old offline changes cannot replace newer ones (tasks) | `src/lib/sync.ts`, `src/components/conflicts.tsx`, `20261231010000_safe_task_edits.sql` | Tests, practice database |
| Voice in Bangla and English | `src/lib/understand.ts`, `src/lib/voice.ts`, `src/components/voice.tsx` | Tests, simulated speech |
| Speech: course codes and subjects spelt right, small talk left out of names, Chrome's other guesses used | `src/lib/understand.ts`, `src/lib/speech.ts` | Tests, simulated speech |
| Automatic reminders 1 day and 5 hours before | `src/lib/reminders.ts`, `server/remind.ts` | Tests |
| To do, In progress, Done | `src/lib/tasks.ts`, `src/components/task-detail.tsx`, `20261231020000_in_progress.sql` | Tests, practice database, browser |
| Paid AI parts are off and hidden | `src/lib/ai.ts` | Tests, browser |
| A large Speak button on the laptop too | `src/app.tsx`, `src/styles.css` | Browser |
| Pastel look: cream, lilac and mauve, Poppins letters, new icon colours; light all day unless changed in Settings | `src/styles.css`, `src/lib/appearance.ts`, `public/` | Tests, browser |

## Still to check on the real devices

- [ ] A task added on the phone appears on the Mac
- [ ] A reminder arrives on the Samsung S21 while the app is closed
- [ ] Voice with a real microphone hears the words right (it works, but words were misheard on 2026-12-31)
- [ ] Changing one task on both devices while one is offline shows the question

## Still to do

- [ ] Look at the 7 security warnings that `npm install` shows
- [ ] Protect lists, habits and settings against old offline changes too

## Good to know

- Supabase pauses a free project after about a week with little use. Reminders stop until it is resumed.
- The tests run on made-up data and a practice database, not on the live one.
