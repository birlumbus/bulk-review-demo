# Bulk change review demo

A small demo of one interface: a person checking a batch of changes that an AI agent or a script prepared as a CSV file, before anything is saved. Each row of the file is filed under Problems, Needs input, Will apply or No change, and a confirmation table shows every old value struck through beside its replacement, with risky changes flagged. An applied batch can be undone for 30 days, and undo skips any value that was edited afterwards and says which rows it skipped and why.

The subject is a made-up chain of bike shops, Fettle & Spoke. All shops, hours and phone numbers are invented. There is no backend: the data lives in the browser tab and reloading the page starts again.

![The confirmation table, with flagged changes listed first](docs/screenshots/3-confirm-desktop.png)

## Run it

Needs a current Node release: 22.12 or newer, 24 or 26.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run build` type-checks the project and writes a static site to `dist/`. Asset paths are relative, so the folder can be served from any path on a static host.

## The flow

1. **Choose a file.** Pick one of three sample CSV files, or upload one. Each row is one change: `shop`, `setting`, `value`, and optionally `action` (`set` or `delete`) and `note`.
2. **Preview.** Every row is in exactly one of four groups, with counts. A row that needs input can be answered in place (a missing or invalid value, which of two shops a short name means, which of two conflicting rows to use). Any row can be excluded.
3. **Confirm.** A table of only the values that will change, old value struck through beside the new one. Flagged changes are listed first and have to be acknowledged before the batch can be applied.
4. **Result.** How many changes were saved, what was left out and why, and until when the batch can be undone.
5. **Recent changes.** Undo a batch within 30 days. The undo is previewed first: which values go back, and which are skipped because they were edited after the batch. **Shop settings** is where a value can be edited by hand, to see a later edit being kept.

| Preview | Undo |
| --- | --- |
| ![Preview with rows grouped by outcome](docs/screenshots/2-preview-desktop.png) | ![Undo confirmation naming the row that will be skipped](docs/screenshots/6-undo-confirm-desktop.png) |

More screenshots, at desktop and phone widths, are in [docs/screenshots](docs/screenshots).

## The rules

The rules are plain functions with no React in them, in `src/domain/`.

**Row planning** (`plan.ts`). The rule throughout is not to guess.

- *Problems*: the shop, setting or action is not recognised. The row can't be used.
- *Needs input*: the row is understood but a person has to supply something. A shop name that is only part of a real name is a question, never a silent match, even when only one shop fits.
- *Will apply*: the row changes a saved value.
- *No change*: the row matches what is saved, after both values are put in the same form (`9:00-18:00` equals `09:00–18:00`).
- Two rows that change the same value to different things both need input until one is excluded. Identical repeats apply once.

**Risk flags** (`plan.ts`): a delete, a change to a shop that is switched off, and hours that close a day which is open now.

**Undo** (`undo.ts`).

- A batch can be undone once, for 30 days after it was applied.
- Each saved value records who wrote it last. Undo puts a value back only where the batch's own write is still the latest one.
- A value written again after the batch, by hand or by a later batch, is skipped. The newer value stays, and the batch records which rows were skipped and why.
- Undo restores the whole earlier record, including who wrote it, so an older batch can still be undone after a newer one.

## What is tested

`npm test` runs 85 tests with Vitest.

- `plan.test.ts`: the four groups, answers from the person, ambiguous shops, conflicts and repeats, exclusions, and each risk flag.
- `undo.test.ts`: applying a batch, restoring replaced, added and deleted values, the 30-day window at its edges, skipping values edited by hand or by a later batch, and undoing two batches in either order.
- `csv.test.ts` and `settings.test.ts`: reading CSV (quotes, line endings, blank rows, missing columns) and checking each kind of value.
- `samples.test.ts`: pins what each sample file does against the starting data.
- `App.test.tsx`: the flow in a simulated browser, driven by role and label as a keyboard or screen-reader user would find things: preview to applied batch, the acknowledgement for flagged changes, upload errors, and undo keeping a later edit.

## Accessibility

- Every control is reachable and usable by keyboard, with one visible focus ring throughout.
- When the screen changes, focus moves to the new heading. When a row moves to another group, focus goes to the heading of the group the person was working in.
- Tables are real tables with a caption and row and column headers. On a narrow screen they become stacked blocks and keep explicit table roles, so they are still announced as tables.
- Old and new values use `<del>` and `<ins>` with the words "was" and "now" for screen readers.
- Changes are announced through one polite status region; form errors are announced as alerts and tied to their fields.
- Colour is never the only signal: each group and each flag has an icon and a label. Light and dark themes follow the system setting.
- Usable from 375px wide.

## Code layout

```
src/
  domain/   rules and data: csv, settings, plan, apply, undo, seed, samples
  steps/    the four steps of reviewing a file
  views/    Recent changes and Shop settings
  ui/       buttons, icons, the old-to-new value display
  App.tsx   state, navigation and announcements
```

Built with React 19, TypeScript, Tailwind CSS 4 and Vite.
