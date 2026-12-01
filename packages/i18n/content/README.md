# Approved content

## `emergency-notice.json`

The notice shown above the facility search, on the web and in the patient app (including offline).

**Only clinical governance writes or approves this text. Never draft, translate or edit it yourself**, and never use
AI to do so (RULE-06).

| Field        | Value                                                                                 |
| ------------ | ------------------------------------------------------------------------------------- |
| `version`    | Version of the approved text. Change it whenever either text changes.                 |
| `approvedBy` | The approving role or group, not a person's name: this file ships in the public apps. |
| `approvedOn` | Date of approval, as `YYYY-MM-DD`                                                     |
| `fr`, `en`   | The approved texts, copied exactly. Use `\n` for a line break.                        |

Nothing is shown unless all five fields are filled in. Until then, `scripts/check-release-content.mjs` stops
production releases. Development, preview, staging and CI builds still work.

The check runs automatically for Vercel production builds and EAS production builds. For any other kind of release
(another host, a release build on a laptop, or `eas update`), run this first:

```text
PowerShell:  $env:JORAPHA_RELEASE = 'production'; pnpm release:check
bash:        JORAPHA_RELEASE=production pnpm release:check
```

In the pull request that adds or changes a text, link to the signed approval.
