# Drift for Firefox

In Firefox, open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and choose `manifest.json` from this directory. Firefox unloads temporary extensions when it exits. A permanent installation on Firefox Release requires a Mozilla-signed XPI.

Click Drift in the Firefox toolbar and select **Copia selezione o pagina**. Paste the resulting `@firefox` message into Drift and add your question. The extension shares the selection or visible text from the active HTTP(S) tab. It strips the query string and fragment from the URL. Firefox can block access to privileged pages.

To install the companion skill, copy `SKILL.md` to `~/.config/drift/skills/firefox/SKILL.md`.
