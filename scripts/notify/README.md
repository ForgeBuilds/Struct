# User email alerts

Small, dry-run-first scripts for telling real users about serious bugs (e.g. the
Windows issue). No email is sent unless you pass `--send`.

## 1. Get recipients

Only email people who actually created an account with you. In the Supabase SQL
editor:

```sql
select u.email, coalesce(p.display_name, split_part(u.email, '@', 1)) as name
from auth.users u
left join public.profiles p on p.id = u.id
where u.email is not null and u.deleted_at is null
order by u.created_at desc;
```

Export the result as CSV with the header `# email,name` and save it as
`scripts/notify/recipients.csv` (gitignored).

Heads up: the database does not store each user's operating system, so you
cannot filter to Windows users from it. Either email everyone with a Windows
notice, or start recording the platform (e.g. in the profile or an events table)
so future alerts can be targeted.

## 2. Write the email

Edit `windows-bug-alert.md`:

- The first line is `Subject: …`.
- `{{name}}`, `{{email}}` and any `--var key=value` you pass are substituted.
- Always keep a real "what to do" and an unsubscribe line.

## 3. Preview (default, sends nothing)

```bash
node scripts/notify/send-email.mjs \
  --template scripts/notify/windows-bug-alert.md \
  --recipients scripts/notify/recipients.csv \
  --var version=1.19.0 --var fixed=1.20.1
```

## 4. Send

Use an SMTP account you control (Gmail app password, Fastmail, Resend SMTP,
your own mail server…):

```bash
SMTP_HOST=smtp.gmail.com SMTP_PORT=465 SMTP_USER=you@example.com \
SMTP_PASS="app password" SMTP_FROM="Struct <you@example.com>" \
node scripts/notify/send-email.mjs \
  --template scripts/notify/windows-bug-alert.md \
  --recipients scripts/notify/recipients.csv \
  --var version=1.19.0 --var fixed=1.20.1 \
  --send
```

- Sends one email every ~1.2s (`--delay`) with one retry, and appends each
  success to `sent-log.jsonl`.
- `--limit 10` caps a run while you test.
- Check your provider's daily sending limits; a new SMTP account can be
  throttled.

## Rules

- Account holders only, no scraped or purchased addresses.
- Include the unsubscribe line and honour replies.
- Don't commit recipient lists or logs (`.gitignore` already covers them).
