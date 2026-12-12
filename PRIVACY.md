# Privacy and GDPR

Mail Tracker is built so the person sending the email stays in control, and the person receiving it is treated fairly. This page explains what is collected, where it lives, and the tools you have to respect your recipients' rights.

> This is a technical description, not legal advice. If you use Mail Tracker for business in the EU or UK, check your own obligations (lawful basis, transparency, records) with someone qualified.

## Who holds the data

There is no central Mail Tracker service. **Every user runs their own copy** on their own Supabase (database) and Vercel (server) accounts. MADE by Goutham never receives, stores, or sees anyone's data.

In GDPR terms, **you, the sender running your copy, are the data controller** for the tracking data your copy collects. Supabase and Vercel act as your processors under their own terms. For EU users, choose an EU region when you create your Supabase project.

## What is collected

When you send a tracked email, your copy stores:

| Data | Why | Notes |
|---|---|---|
| Recipient names and email addresses, subject line, sender address | To show you which email was opened | Read from the Gmail compose window when you press Send |
| Original link addresses in the email | To redirect clicks to the right page | Only links in your own text, never quoted replies |
| Time of each open and click | The core feature | |
| A short device label, like "Apple Mail on iPhone" | Context for an open | Worked out on the fly. **The raw browser string (User-Agent) is never stored** |
| City and country of an open | Context for an open | Comes from Vercel's network data. **Can be switched off** in Settings; switching it off also erases stored locations |

What is **never** stored:

- **IP addresses**, in any form.
- Raw User-Agent strings.
- Email bodies or attachments.
- Your inbox. The extension only reads the email you are sending, at the moment you send it.
- Your private key. The database stores only a one-way SHA-256 hash of it.

## Built-in safeguards

- **Data minimisation (Art. 5(1)(c)):** only the fields above, nothing more. Opens through Gmail's and Apple's image proxies keep their location blank, because it would only point to a data centre.
- **Storage limitation (Art. 5(1)(e)):** everything is deleted automatically after your retention period: 30 days, 90 days (the default), 6 months or 1 year. A daily clean-up job runs in the database, and old data is also removed whenever you open your list.
- **Right of access and portability (Art. 15, 20):** *Export my data* downloads everything your copy holds about your account as JSON.
- **Right to erasure (Art. 17):** *Delete this email* removes one email and all its opens and clicks. *Delete all my data* erases everything, including phone alert devices.
- **Right to object, for recipients (Art. 21):** every server has a public opt-out page at `/optout/`. A recipient enters their address; tracking stops for all past and future emails to them through that server, and their existing open and click records are deleted. Only a SHA-256 hash of the address is kept, so the list can't be read back.
- **Transparency (Art. 13):** turn on *Add "this email is tracked" note* to add a small line with an opt-out link to every tracked email.
- **Security (Art. 32):**
  - All tables have row-level security turned on with no public access.
  - Only your server, holding your secret service key, can call the database functions.
  - Each account can only see its own data.
  - All traffic is HTTPS.
  - The extension asks only for access to `mail.google.com`.
- **Your own views don't count:** the extension blocks your own browser from loading your tracking pixel. When you open your own sent emails, those views are discarded too.

## Google sign-in (optional)

If you turn on *Sign in with Google*, sign-in goes through Supabase Auth with Google's standard sign-in, using the basic `email` and `profile` permissions. Mail Tracker never asks for access to your Gmail data. Your Google account ID is combined with a secret (`OWNER_PEPPER`) and hashed to form your account, so the tracking tables never contain your Google identity.

## Push alerts

If you turn on phone alerts, your phone's browser gives your server a push address. It is stored so your server can send alerts, and deleted when you turn alerts off, sign out, or delete all data.

## Limits you should know about

- Email tracking is never 100% accurate. Image blocking, privacy proxies (Apple Mail Privacy Protection) and security scanners can hide opens or create false ones.
- Some recipients consider tracking intrusive. The opt-out page and the tracked-email note are there so you can be upfront about it.
