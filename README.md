# Bulk change review demo

A small demo of one interface: staff who look after many AI agents changing those agents' instructions in bulk. The changes arrive as a CSV file, prepared by a person or by an AI assistant. Before anything is saved, each row is filed under Problems, Needs input, Will apply or No change, and a grid with one square per agent shows which agents the batch reaches and what it does to them. An applied batch can be undone for 30 days, and undo skips any instruction that was changed afterwards and says which and why.

The subject is made up, belongs to no particular trade, and is named as a placeholder: Company A has 336 branches in six regions (Region 1 to Region 6), and each branch (Branch 101 to Branch 647, where the first digit is the region) has one AI agent that answers customers' messages. The instructions and the phone number are invented. There is no backend: the data lives in the browser tab and reloading the page starts again.

![Preview of a batch, with the agent grid above the rows](docs/screenshots/02-preview.png)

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

## The agent grid

The grid is on every screen once a file is chosen, and on Preview and Confirm it stays at the top of the window while the rows scroll under it, so it is in view whichever row is pointed at. On a phone only the squares stay, and in a short window they are drawn smaller. At rest the grid always shows the same thing: one square per agent, grouped by region, shaded by how many instructions that agent applies on every reply. Its panel is dark in both themes, so a brighter square means more instructions. Amber marks an agent with 17 or more, which the demo treats as too many.

- **Now / After this batch** switches between today's counts and the counts the batch would leave. Agents the batch pushes over the limit get an outline.
- **Pointing at a row** shows that row's footprint: the agents it changes, in the colour of its verb (green for add, purple for update, red for remove). A caption says the same in words, such as "115 agents lose this instruction". Agents that still need an answer are drawn hollow. A click or a tap anywhere on a row keeps its footprint shown, and so does its agent count, which is the control a keyboard reaches.
- **Pointing at a square** names the agent, gives its counts before and after, and lists the rows that change it. The rows that don't change it fade.
- After a batch is applied or undone, the squares redraw in a short wave. It is skipped when the system asks for reduced motion.

| A row's footprint, with the page scrolled | One agent |
| --- | --- |
| ![The agents a Remove row reaches, in red](docs/screenshots/03-preview-row-pointed.png) | ![An agent's counts and the rows that change it](docs/screenshots/04-preview-agent-pointed.png) |

## The flow

1. **Choose a file.** Each of three sample files has a Review button, and a file can be uploaded instead. Each row is one change to one named instruction on many agents: `action` (`add`, `update` or `remove`), `instruction` and `agents` (`all`, or region and agent names separated by semicolons), with optional `text`, `when`, `replaces` and `note`.
2. **Preview.** Every row is in exactly one of four groups, with counts. A count is a link to its group. Clicked with a mouse, it brings the group's first row to the pointer, and that row is not lit until the pointer moves: a still pointer is not pointing. Each row starts with a square in its verb's colour holding a plus, a pencil or a minus, and its wording is marked the same way: added wording on green, removed wording struck through on red, and for an update the old words struck through and the new words on purple. A row that needs input is answered in place. Any row can be excluded.
3. **Confirm.** A table of the rows that will apply, with changed wording marked word by word. Flagged rows are listed first and have to be acknowledged before the batch can be applied.
4. **Batch applied.** What was saved, what was left out and why, and until when the batch can be undone.
5. **History.** Undo a batch within 30 days. The undo is previewed first: how many instructions go back, and which are skipped because they were changed after the batch.
6. **Agents.** One agent's instructions, which can be edited by hand. This is where to make a later edit and see undo keep it.

On a first visit one glowing outline marks the next thing to do. Nothing on the page explains what to do. The path it takes:

1. The first file's row.
2. On Preview, the link to the rows that will apply, which start below the fold. A click brings the first of them to the pointer, with the outline on it; scrolling there works too.
3. The first addition, the first update and the first removal among those rows, one after the other. The outline goes on to the next as soon as the one it is on is pointed at or tapped, and only that one counts, so all three colours are seen on the grid.
4. Continue, the acknowledgement, Apply.

The outline is always on something real: while a row is out of view there is no stand-in for it, and the outline is seen leaving in that direction. Two things draw the eye to it without making anything bigger:

- **It moves.** When the next thing to do changes, the outline glides from where it was to where it is now, changing size on the way, and lands with a ripple. A small link or button across the page is found by following the movement.
- **Small targets pulse.** Around a link, a button or the tick box a ring keeps spreading out and fading, which reaches further than the outline itself. A whole row only breathes.

The outline does not hold anyone on a row: the row keeps its footprint for as long as the pointer stays. None of it comes back after a batch is applied. With reduced motion asked for, the outline is simply in its new place: nothing glides or pulses.

| Confirm | Undo |
| --- | --- |
| ![The confirmation table, flagged rows first](docs/screenshots/06-confirm.png) | ![Undo confirmation naming the instructions it will skip](docs/screenshots/08-undo-confirm.png) |

More screenshots, including phone width and the dark theme, are in [docs/screenshots](docs/screenshots).

## The rules

The rules are plain functions with no React in them, in `src/domain/`.

**Row planning** (`plan.ts`). The rule throughout is not to guess.

- *Problems*: the action isn't recognised, no region or agent has the name given, or the row updates or removes an instruction no agent has. The row can't be used.
- *Needs input*: the row is understood but a person has to decide something.
  - An add with no wording, or no "when".
  - A name that is only part of a region's or an agent's name. It is a question, never a silent match, even when only one name fits.
  - An add where some agents already have an instruction of that name, worded differently. Nothing is overwritten without an answer.
  - An update where some agents' current wording isn't the wording the file says it replaces. Each different wording is answered on its own: replace it or keep it.
  - Two rows that give the same agents different wording for one instruction. Both wait until one is excluded.
- *Will apply*: the row changes at least one agent. The row says how many, and how many it leaves alone because they already match or don't have the instruction.
- *No change*: every agent already matches, or the row repeats an earlier row.

**Flags** (`plan.ts`): a row that removes an instruction, a row that makes an instruction apply on every reply, and a row that takes agents to 17 or more every-reply instructions. The last is worked out across the whole batch, so two rows that each add one are counted together.

**Undo** (`undo.ts`).

- A batch can be undone once, for 30 days after it was applied.
- Each saved instruction records who wrote it last. Undo puts an instruction back only where the batch's own write is still the latest one.
- An instruction written again after the batch, by hand or by a later batch, is skipped. The newer wording stays, and the batch records what was skipped and why.
- Undo restores the whole earlier record, including who wrote it, so an older batch can still be undone after a newer one.

## What is tested

`npm test` runs 96 tests with Vitest.

- `plan.test.ts`: the four groups, each kind of question and its answers, partial names, conflicts and repeats, exclusions, each flag, and the counts the grid draws.
- `undo.test.ts`: applying a batch, restoring reworded, added and removed instructions, the 30-day window at its edges, skipping instructions changed by hand or by a later batch, and undoing two batches in either order.
- `csv.test.ts` and `instructions.test.ts`: reading CSV (quotes, line endings, blank rows, missing columns), checking names, wording and conditions, and the word-by-word comparison.
- `samples.test.ts`: pins what each sample file does against the starting data.
- `App.test.tsx`: the flow in a simulated browser, driven by role and label as a keyboard or screen-reader user would find things: preview to applied batch, the acknowledgement for flagged rows, conflicting rows, upload errors, undo keeping a later edit, a click on a row keeping its footprint, and the outline's path on a first visit.

## Accessibility

- Every control is reachable and usable by keyboard, with one visible focus ring throughout.
- The grid is a picture of facts that are also on the page as text. To a screen reader it is one image with a summary; the counts, the agents a row changes and each flag are in the rows and the table. Moving keyboard focus to a row's agent count shows the same footprint that pointing at the row does.
- When the screen changes, focus moves to the new heading. When a row moves to another group, focus goes to the heading of the group the person was working in.
- Tables are real tables with a caption and row and column headers. On a narrow screen they become stacked blocks and keep explicit table roles, so they are still announced as tables.
- Removed and added wording uses `<del>` and `<ins>` with the words "was" and "now" for screen readers.
- Changes are announced through one polite status region; form errors are announced as alerts and tied to their fields.
- Colour is never the only signal: each group is named beside its colour, each verb is written out beside its own symbol, and each flag has an icon and a label. The green and red used for add and remove also differ in lightness, so they stay apart for people with red-green colour blindness. Light and dark themes follow the system setting.
- Usable from 375px wide.

## Code layout

```
src/
  domain/   rules and data: csv, instructions, plan, apply, undo, diff, seed, samples
  steps/    the four steps of reviewing a file, and the grid for a batch not yet applied
  views/    History and Agents
  ui/       the agent grid, buttons, icons, the old-to-new wording display
  App.tsx   state, navigation and announcements
```

Built with React 19, TypeScript, Tailwind CSS 4 and Vite.
