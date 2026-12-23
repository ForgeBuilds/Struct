#!/usr/bin/env node
/**
 * Send a templated email to a list of recipients.
 *
 * Dry-run by default; nothing leaves the machine without --send.
 *
 *   node scripts/notify/send-email.mjs \
 *     --template scripts/notify/windows-bug-alert.md \
 *     --recipients scripts/notify/recipients.csv \
 *     --var version=1.19.0 --var fixed=1.20.1
 *
 * Recipients can also live in scripts/notify/.env (gitignored):
 *
 *   RECIPIENTS=you@example.com,teammate@example.com
 *
 *   SMTP_HOST=smtp.gmail.com SMTP_PORT=465 SMTP_USER=you@example.com \
 *   SMTP_PASS="app password" node scripts/notify/send-email.mjs ... --send
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";

// Load local credentials from scripts/notify/.env (gitignored) if present.
const envPath = "scripts/notify/.env";
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const value = match[2].replace(/^["']|["']$/g, "");
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

const args = process.argv.slice(2);
const option = (name, fallback = undefined) => {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const next = args[index + 1];
  return next && !next.startsWith("--") ? next : true;
};
const flag = (name) => args.includes(`--${name}`);

const templatePath = option("template");
// Recipients come from --recipients <file>, or from RECIPIENTS in .env
// (comma-separated) when no file is given.
const recipientsArg = option("recipients");
const recipientsEnv = process.env.RECIPIENTS;
if (!templatePath || (!recipientsArg && !recipientsEnv)) {
  console.error(
    "Usage: send-email.mjs --template <file> [--recipients <csv|json>] [--send] [--dry-run]",
  );
  process.exit(2);
}

const send = flag("send");
const delayMs = Number(option("delay", 1200));
const limit = Number(option("limit", 0)) || 0;
const logPath = String(option("log", "scripts/notify/sent-log.jsonl"));

// --var key=value pairs available in the template.
const variables = {};
for (let index = 0; index < args.length; index += 1) {
  if (args[index] !== "--var") continue;
  const pair = args[index + 1] ?? "";
  const eq = pair.indexOf("=");
  if (eq > 0) variables[pair.slice(0, eq)] = pair.slice(eq + 1);
}

function fill(text, vars) {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

const template = readFileSync(templatePath, "utf8");
const isHtml = /\.html?$/i.test(templatePath);
let subjectTemplate = "Struct update";
let bodyTemplate = template;
let htmlTemplate = "";
if (isHtml) {
  // HTML emails keep the subject in a comment and the text part in a sibling .txt.
  const match = template.match(/<!--\s*Subject:\s*([\s\S]*?)\s*-->/i);
  subjectTemplate = match ? match[1].trim() : "Struct update";
  htmlTemplate = template;
  const textPath = templatePath.replace(/\.html?$/i, ".txt");
  bodyTemplate = existsSync(textPath)
    ? readFileSync(textPath, "utf8")
    : template.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
} else {
  const firstLine = template.split(/\r?\n/)[0] ?? "";
  subjectTemplate = firstLine.startsWith("Subject:")
    ? firstLine.slice("Subject:".length).trim()
    : "Struct update";
  bodyTemplate = firstLine.startsWith("Subject:")
    ? template.slice(firstLine.length).trimStart()
    : template;
}

const recipients = (() => {
  if (!recipientsArg) {
    // Inline list from .env: "a@x.com, b@y.com" (names default to the local part).
    return String(recipientsEnv ?? "")
      .split(/[,;]/)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((email) => ({ email, name: email.split("@")[0] }));
  }
  const raw = readFileSync(recipientsArg, "utf8");
  // JSON export (Supabase rows) or a plain CSV.
  if (/\.json$/i.test(recipientsArg)) {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [];
    return list.map((entry) =>
      typeof entry === "string"
        ? { email: entry.trim(), name: entry.split("@")[0] }
        : {
            email: String(entry.email ?? "").trim(),
            name: String(entry.display_name ?? entry.name ?? String(entry.email ?? "").split("@")[0]),
          },
    );
  }
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const [email, ...rest] = line.split(",");
      return {
        email: (email ?? "").trim(),
        name: rest.join(",").trim() || (email ?? "").split("@")[0],
      };
    });
})()
  .filter((recipient) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipient.email));

if (recipients.length === 0) {
  console.error("No valid recipients found in", recipientsArg ?? "RECIPIENTS");
  process.exit(1);
}

const queue = limit > 0 ? recipients.slice(0, limit) : recipients;
console.log(`Template : ${templatePath}`);
console.log(`Recipients: ${queue.length}${limit ? ` (of ${recipients.length}, --limit ${limit})` : ""}`);
console.log(`Mode     : ${send ? "SEND" : "dry-run"}`);

if (!send) {
  const preview = queue[0];
  const vars = { name: preview.name, email: preview.email, ...variables };
  console.log("\n--- Subject ---\n" + fill(subjectTemplate, vars));
  console.log("\n--- Body (first recipient) ---\n" + fill(bodyTemplate, vars));
  console.log("\nNothing was sent. Re-run with --send to deliver.");
  process.exit(0);
}

const host = process.env.SMTP_HOST;
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_PASS;
const from = String(option("from", process.env.SMTP_FROM ?? user ?? ""));
if (!host || !user || !pass || !from) {
  console.error("Set SMTP_HOST, SMTP_USER, SMTP_PASS (and optionally SMTP_FROM) before sending.");
  process.exit(1);
}

const { createTransport } = await import("nodemailer");
const transport = createTransport({
  host,
  port: Number(process.env.SMTP_PORT ?? 465),
  secure: String(process.env.SMTP_SECURE ?? "true") !== "false",
  auth: { user, pass },
});

let sent = 0;
let failed = 0;
for (const recipient of queue) {
  const vars = { name: recipient.name, email: recipient.email, ...variables };
  const subject = fill(subjectTemplate, vars);
  const text = fill(bodyTemplate, vars);
  let delivered = false;
  for (let attempt = 1; attempt <= 2 && !delivered; attempt += 1) {
    try {
      await transport.sendMail({
        from,
        to: recipient.email,
        subject,
        text,
        ...(htmlTemplate ? { html: fill(htmlTemplate, vars) } : {}),
      });
      delivered = true;
    } catch (error) {
      if (attempt === 2) {
        failed += 1;
        console.error(`✕ ${recipient.email}: ${error instanceof Error ? error.message : error}`);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }
  if (delivered) {
    sent += 1;
    appendFileSync(logPath, JSON.stringify({ at: new Date().toISOString(), email: recipient.email, subject }) + "\n");
    console.log(`✓ ${recipient.email}`);
  }
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

console.log(`\nDone: ${sent} sent, ${failed} failed. Log: ${existsSync(logPath) ? logPath : "(none)"}`);
process.exit(failed > 0 ? 1 : 0);
