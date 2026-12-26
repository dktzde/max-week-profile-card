# Changelog

## 0.12.2
<sub>2026-12-26</sub>

- The acknowledgement no longer depends on the clock of the phone or PC. If that clock was a few seconds ahead of Home Assistant, the card showed "not sent (unchanged)" although the thermostat had confirmed the programme.

## 0.12.1
<sub>2026-12-25</sub>

- A day the thermostat did not acknowledge is a draft again, so "Send" works as the card says ("send again"). Before, its values were lost.
- Unsent changes are kept per day: if another day is changed elsewhere, the card takes it over instead of sending the old values back. The same for the wish curve, also when the thermostat or `wish_entity` is unavailable for a while.
- A day put back to its old value right after "Send" stays a draft, even if the thermostat reports the change afterwards.
- "Calculate setpoints" also works for a thermostat without a week programme.
- All thermostats of a room get the programme shown when "Send" was pressed, even if something changes while sending.
- A day missing in the programme: "+ Section" creates it (the whole day at the temperature of the start programme), and the group dialog no longer offers it as a source. Before, it could empty the whole group and send empty programmes.
- Error messages and thermostat names are always shown as text (they could be read as HTML).
- Several cards on one page can use a different `language`.

## 0.12.0
<sub>2026-12-22</sub>

- Thermostats without a week programme (for example just paired with max2mqtt): instead of only "No week programme" the card offers a start programme, one temperature for the whole week (the eco temperature, otherwise 17 °C). It is a draft: edit it as usual, nothing is sent before "Send", and then all seven days are sent.

## 0.11.2
<sub>2026-12-03</sub>

- Phones: editing a field in the table no longer closes the keyboard or loses the field. The table stays in place when the card redraws, so Tab/Next goes to the next field and a redraw while typing no longer applies the half-typed value.
- Enter applies the value and leaves the field.
- A ✕ in the table deletes only with a click or tap that started on it – the tap that ends editing a field no longer deletes the row (on phones it could land on the ✕ of the edited row). Tab skips the ✕ buttons.
- An empty temperature field keeps the old value instead of setting the lowest temperature.
- A typed value is discarded if another card of the group switches the shown day while the field still has the focus (it no longer lands in the new day).

## 0.11.1
<sub>2026-11-11</sub>

First stable release (published as a pre-release on 2026-11-11, marked as stable on 2026-11-19).

- "Calculate setpoints": radio dropouts (unavailable/unknown) no longer split one manual change into several ✋ hints; the dropouts themselves are still skipped when learning.
- The configured `title` and `temperature_name` are escaped before they are shown (they could be read as HTML).

## 0.11.0 (pre-release)
<sub>2026-11-07</sub>

- `link_midnight`: the section from 00:00 always takes the temperature of the last section of the day; dragging either moves both, the first and the last section cannot be deleted on their own, a double-click into the night adds the new section before it. Days that differ (e.g. from the thermostat) are listed and aligned with the next change of that day.
- `duty_cycle`: radio duty cycle of the max2mqtt bridge next to the title, updated without redrawing the card.
- Read-only cards draw the history of `temperature_sensor` (label `temperature_name`, current value in the title row).
- History is only loaded while the card is visible (a closed pop-up loads nothing), and the same request is shared by all cards on the page.

## 0.10.0 (pre-release)
<sub>2026-11-06</sub>

First public version.

- Texts in English and German, chosen by the Home Assistant language (option `language` to override).
- Option `boiler` (the older name `kessel` still works); a refusing `send_script`/`wish_script` may answer `message` (or `meldung`).
- "Calculate setpoints" (wish curve, room model) is marked experimental and needs `wish_script` and `wish_entity`.
- Card picker entry with a stub configuration.

## 0.1.0 to 0.9.2
<sub>2026-11-04 to 2026-11-06</sub>

Test versions in my own Home Assistant, German only, not published: curve editor, Mon–Fri/Sat–Sun/All groups, input fields, "Actual + valve", acknowledgement per day (max2mqtt ≥ 1.6.2), several thermostats per room, "Calculate setpoints" with room model.
