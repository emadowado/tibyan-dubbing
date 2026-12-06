# UI strings

One file per UI language in `locales/` (prompt §6.7, ICU message format via `i18next-icu`).

- `ar.json` is the source of truth; missing keys in other files fall back to Arabic.
- `en.json` is written in full.
- `ur.json`, `id.json`, `tr.json`, `fr.json`: **pending human review.** They are first-pass translations of UI chrome only (no religious content) and must be checked by a native speaker before launch.
- Plurals: `{count, plural, …}` with the pre-formatted number passed as `{n}` (`formatNumber(count, lang)`) so numerals follow spec §8.4.
