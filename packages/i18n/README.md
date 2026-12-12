# Translations

`locales/fr.json` and `locales/en.json` are the only source of the UI strings. Tolgee or Weblate works on a copy.

1. `pnpm i18n:export <folder>` writes `fr.json` and `en.json` as flat files (`"key.path": "text"`).
2. In Tolgee or Weblate, create a project with French as the base language and upload both files (flat JSON, ICU
   messages). Translators work there.
3. Export the files from the tool into a folder and run `pnpm i18n:import <folder>`. It refuses the whole return if a
   key is missing, a text is empty, a message is not valid ICU or a `{placeholder}` differs, and when the French text
   changed since the export. French is edited here, not in the tool.
4. Review the diff in a pull request like any other change. Clinical wording also needs clinical governance.

`pnpm i18n:check` runs the same checks; the tests run them in CI, so a missing French or English key fails the build.
ESLint refuses user-facing text written in a component, also in `aria-label`, `alt`, `placeholder` and `title`.

The export contains interface text only, never patient data. The emergency notice in `content/` is not part of it: see
`content/README.md`.

Health information for patients (text, audio and video, also in Fulfulde and Gbaya) is not a UI string. An administrator
adds it under `/admin/content` and a clinician approves it under `/clinician/content`.
