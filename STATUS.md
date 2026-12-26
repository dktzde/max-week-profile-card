# Status and next steps

Handover file for the maintainer and for Claude Code sessions working on this repository. **Read this first, and update it after every step** (state, decisions, next steps), so the next session can continue without the chat history.

Last updated: 2026-12-26 (0.12.2, PR open)

## Current state

- **0.12.2 (2026-12-26, PR open, no release yet):** the acknowledgement is recognised by a status that differs from the one before sending, no longer by comparing its time with the clock of the phone/PC. Reported by the maintainer on 2026-12-25: the card always said "not sent (unchanged)", but the history of the thermostat shows the programmes sent at 18:27 and 18:28 and acknowledged 1–2 seconds later. A device clock more than about 5 seconds ahead gives exactly this; the clock itself was not measured. Tested with `node --test` only.
- **0.12.1 (2026-12-25, PR #14, GitHub release `v0.12.1`; installation from the Marketplace by the maintainer pending):** fixes the six bugs found while writing the unit tests: day not acknowledged, day changed elsewhere, day missing in the programme (two bugs), messages not escaped, language shared by all cards. Tested with `node --test` only. Not checked yet: in the browser and with a real thermostat.
- **0.12.0 (2026-12-22, PR #11 merged, GitHub release `v0.12.0`; on the device since 2026-12-22 18:47):** a thermostat without the attribute `programme` (just paired) gets a button that creates a flat draft for all days; discarding removes it again. CodeRabbit: 5 findings fixed (button appears when the RF address arrives later, `temp_step` grid, no allowed temperature, group matches the shown day, Send/Discard locked while sending). Tested in Node with a mocked Home Assistant (34 checks; output with an existing programme identical to 0.11.2). Checked by the maintainer in the browser on 2026-12-22: editing with an existing programme. Not checked yet: the start button with a thermostat without a programme.
- **0.11.2 (2026-12-03, PR #8 merged, GitHub release `v0.11.2`; installation from the Marketplace by the maintainer pending):** fixes editing the table on phones (reported by the maintainer on Android/Chrome in a pop-up: after changing a temperature and moving on, the row was sometimes deleted; after Enter the keyboard area stayed black and the table could not be reached). Cause on the card's side: every edit redrew the whole card and replaced the focused field (keyboard closed abruptly, Tab/Next lost, a redraw while typing applied the half-typed value, a tap could act on a stale layout). Now the table stays in place, Enter leaves the field, a ✕ deletes only with a click/tap that started on it and not with the tap that committed a field, Tab skips ✕, an empty field keeps the old value, a typed value is discarded if the shown day changes meanwhile (CodeRabbit on PR #8). Tested in headless Chromium with phone emulation (touch taps, Enter, Tab, IME "Next", redraw while typing, merge, delete, group dialog, read-only card; 21 checks, the old version fails 7 of them). **Not checked yet:** on the phone; whether the black area after closing the keyboard is gone (it may be a browser/pop-up issue, the maintainer restores it by switching apps).
- **HACS validation (2026-11-19):** workflow `.github/workflows/hacs.yml` runs `hacs/action` (category `plugin`) on every pull request, on pushes to `main`, on the 7th of every month and on demand. It keeps the repository installable as a custom repository. Submitting to the HACS default list (`hacs/default`) was dropped by the maintainer on 2026-11-22.
- **0.11.1 (2026-11-11), stable since 2026-11-19** (PR #3 and #2 merged; GitHub release `v0.11.1` was a pre-release until 2026-11-19, then marked as stable and latest; pre-release notes removed from the READMEs): radio dropouts (unavailable/unknown) no longer count as new manual changes in "Calculate setpoints" (dropouts stay skipped intervals, CodeRabbit on PR #3) (real history of one night: 8 ✋ entries before, 1 after); configured `title` and `temperature_name` are escaped (CodeRabbit on PR #2). **On the device since 2026-11-11; since 2026-11-22 installed as a custom repository from the Home Assistant Marketplace** (release `v0.11.1`, file identical to the repository) instead of a manually copied file. **Checked by the maintainer on 2026-11-22** in the browser on PC and phone with German texts: pop-ups, duty cycle, midnight link, ✋ hints, "Calculate setpoints" (day/eco, overshoot, forecast, acknowledgement), only one ✋ entry per real manual change. Not checked yet: English texts.
- **0.11.0 (2026-11-07), merged with 0.11.1 (no own release):** `link_midnight`, `duty_cycle`, history of `temperature_sensor` on read-only cards, history only while visible and shared between cards. Tested in Node with a mocked Home Assistant and DOM (24 checks: coupling via field, drag, insert, delete, edges, groups, unchanged without the option, live duty cycle, read-only history, nothing loaded while hidden, one shared request). **On the device since 2026-11-07 15:00** in the maintainer's new heating dashboard (one pop-up per room, boiler card on top); checked in the browser with 0.11.1 on 2026-11-22.
- **0.10.0 (2026-11-06), pre-release:** first public version, English/German texts. Tested in Node with a mocked Home Assistant (render in `en` and `de`, insert/delete, group dialog, blocked temperature, send via text entities, acknowledgement, "Calculate setpoints" with synthetic history). Not checked in a browser yet.
- **On the device:** the German test version 0.9.2 ran in the maintainer's Home Assistant since 2026-11-04 (kitchen, one more room, living room with three thermostats); sending a day was acknowledged on 2026-11-05. 0.10.0 not checked on the device yet.

## Next steps

0. ~~Check 0.11.1 in the browser~~ – done 2026-11-22 (PC and phone, German texts).
1. Check the English texts in the browser (Home Assistant language set to English).
2. ~~Screenshot for the README~~ – added 2026-11-19 (`images/screenshot.jpg`, German texts, linked with a full URL so HACS shows it too).
3. "Calculate setpoints": document the helper script and sensor (wish storage) or make the storage part of the card.

## Known issues and backlog

- Dragging in the Home Assistant companion app not verified.
- `wish_entity` default is still `sensor.max_wunschprogramme` (name from the maintainer's setup).

## Decisions and conventions

- One JavaScript file, no build step, no dependencies (HACS type Dashboard).
- Option names stay compatible with the maintainer's dashboard; English aliases are added instead of renames.
- Texts: all user-visible strings live in `I18N` (`en`, `de`) at the top of the file. Every card uses its own language (`this._t`), nothing about it is shared on the page.
- Drafts are kept per day (`_takeOver`): a day counts as edited if it differs from what the card itself last showed or sent (`base`), not from the reported state; all other days follow Home Assistant. A sent day is remembered until it is acknowledged (`_settle`), because max2mqtt shows it at once and removes it if the thermostat does not answer. `tests/orders.test.mjs` plays all orders of these steps; after a change there run it with longer ones (`ORDERS=7 node --test tests/orders.test.mjs`, about 2 minutes). Only days the user changed are sent, every message costs radio time.
- Versions: patch for small fixes, minor for new features; releases on GitHub. Since 0.11.1 (2026-11-19) releases are normal (stable) releases; the README no longer carries a pre-release note.

## Key files

- `max-week-profile-card.js` – the card
- `tests/` – unit tests, run with `node --test` (no packages needed): `card.mjs` loads the card with a mocked Home Assistant, `dom.mjs` is the small DOM for it
- `README.md`, `README.de.md` – documentation (English, German)
- `CHANGELOG.md`, `hacs.json`, `LICENSE`
- `.github/workflows/hacs.yml` – HACS validation; `tests.yml` – unit tests
- `images/screenshot.jpg` – screenshot used in both READMEs
