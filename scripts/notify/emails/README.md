# Drafted user emails

HTML + plain-text versions of the Windows bug alert, sent as a cold-but-personal
note from the founder/developer.

```
emails/
  windows-bug-alert.html   full HTML email (inline CSS, custom header graphic)
  windows-bug-alert.txt    plain-text alternative (sent as the text part)
```

## The draft

**Subject:** Windows issues in Struct {{version}} (editor, model deletion, voice)

> Hi {{name}},
>
> I'm Madhusudhan, the founder and developer of Struct. You're getting this
> because you have a Struct account. I found three serious Windows problems and
> I'm fixing them right now.
>
> 1. **Media editor** - videos won't open on Windows ("ffmpeg import error").
>    The Windows build doesn't ship the ffmpeg/base64 helpers the editor shells
>    out to.
> 2. **Local models** - they can't be deleted from the app on Windows. Windows
>    keeps the model file locked while the local server has it loaded.
> 3. **Microphone / Whisper** - dictation and continuous voice don't work on
>    some Windows machines.
>
> Until the fix lands: install FFmpeg and add it to PATH for the media editor;
> stop the local model before deleting it; use a hosted provider for dictation
> or type for now.
>
> I'm sorry about this. These are real bugs, not something you did, and they're
> being actively fixed. A release with the fixes will be published at
> ForgeBuilds/Struct releases and the app will offer it to you.
>
> If you hit anything else, reply to this email or open an issue. Thank you for
> using Struct.
>
> - Madhusudhan, founder & developer
>
> My GitHub: https://github.com/madhusudhan-rgb
> Struct repo: https://github.com/ForgeBuilds/Struct
> ForgeBuilds org: https://github.com/ForgeBuilds
> Report an issue: https://github.com/ForgeBuilds/Struct/issues

## The graphic

The HTML uses inline CSS only (email clients strip `<style>` and ignore modern
layout): table layout, a solid fallback color plus a CSS gradient header, a
rounded monogram tile, an amber "Fix in progress" pill, numbered issue rows and
a bordered workaround box. No images are required, so it renders even with
images blocked.

## Preview / send

```bash
# preview (default, sends nothing)
node scripts/notify/send-email.mjs \
  --template scripts/notify/emails/windows-bug-alert.html \
  --recipients scripts/notify/recipients.json \
  --var version=1.19.0

# send (needs SMTP credentials)
SMTP_HOST=smtp.gmail.com SMTP_PORT=465 SMTP_USER=you@gmail.com \
SMTP_PASS="app password" SMTP_FROM="Struct <you@gmail.com>" \
node scripts/notify/send-email.mjs \
  --template scripts/notify/emails/windows-bug-alert.html \
  --recipients scripts/notify/recipients.json \
  --var version=1.19.0 --limit 1 --send
```

`{{name}}` and `{{version}}` are substituted per recipient. Recipient exports
(`recipients.json` / `.csv`) and send logs are gitignored.
