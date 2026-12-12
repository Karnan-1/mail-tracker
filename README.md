<div align="center">

<img src="extension/icons/128.png" width="88" alt="Mail Tracker icon">

# Mail Tracker

**Know when your email lands. Without handing your inbox to someone else.**

Open and click tracking for Gmail that you host yourself, for free, with privacy built in.

*An open-source project by [MADE by Goutham](https://madebygoutham.space)*

[Set it up](#set-it-up) · [Privacy](PRIVACY.md) · [Phone and iPad](#phone-and-ipad) · [Support the project](#support)

<a href="https://buymeacoffee.com/madebygoutham"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy me a coffee"></a>

<br><br>

<img src="docs/images/gmail.png" alt="Mail Tracker inside Gmail: ticks in the Sent list and a Track on button next to Send" width="900">

</div>

---

## The story

You send the proposal. Then you wait, refreshing, wondering whether it was read, ignored, or buried under forty newsletters.

Email trackers answer that question, but most of them ask for a lot in return. They read your mailbox, route every email through their servers, and keep a profile of everyone you write to.

Mail Tracker takes the opposite approach. It is a small Chrome extension plus a tiny server **that you own**: your own free Supabase database and your own free Vercel server. No company sits in the middle. Your data stays with you, and the people you email get real privacy protections, including a one-click opt-out.

## What it does

- **One-click tracking in Gmail.** A *Track on / off* button sits next to Send and remembers your choice.
- **Ticks in your Sent folder.** Grey means sent, green means opened, double green means opened again. Hover for details.
- **Open and click timeline.** Every open and link click with its time, the device ("Apple Mail on iPhone"), and the city if you allow it.
- **Your own views never count.** Opening your own sent email doesn't trigger an "open".
- **Desktop alerts** the moment someone opens your email or clicks a link.
- **Phone and iPad app** with push alerts. It installs from the browser, no app store needed.
- **Privacy by design:**
  - no IP addresses stored
  - auto-delete after 90 days
  - export and delete buttons
  - a recipient opt-out page
  - an optional "this email is tracked" note

<table>
<tr>
<td width="50%"><img src="docs/images/compose.png" alt="Track on button next to Send"><br><sub>One click to track or not track each email.</sub></td>
<td width="50%"><img src="docs/images/sent-ticks.png" alt="Ticks in the Sent list"><br><sub>Ticks right in your Sent list.</sub></td>
</tr>
</table>

<table>
<tr>
<td width="34%"><img src="docs/images/panel.png" alt="Side panel with tracked emails and a timeline"><br><sub>Side panel: search, filters and a timeline for every email.</sub></td>
<td width="33%"><img src="docs/images/privacy-settings.png" alt="Privacy settings"><br><sub>Privacy controls: location, auto-delete, export, erase.</sub></td>
<td width="33%"><img src="docs/images/popup.png" alt="Toolbar popup with recent activity"><br><sub>Quick view from the toolbar.</sub></td>
</tr>
</table>

## How it works

```
 You press Send in Gmail
        │  the extension adds an invisible 1×1 image and wraps your links
        ▼
 Recipient opens the email ──► their mail app loads the image from YOUR server (Vercel)
        │                                  │ records "opened" + device label
        ▼                                  ▼
 Clicks a link ──► YOUR server notes the click, then forwards them to the real page
                                           │
                                           ▼
                             YOUR database (Supabase) ──► extension, phone app, push alerts
```

## Set it up

You need a Google Chrome browser and three free accounts: [GitHub](https://github.com), [Supabase](https://supabase.com) and [Vercel](https://vercel.com). It takes about 15 minutes, and you don't need to write any code.

### 1. Create your database (Supabase)

1. In Supabase, click **New project**. EU users: pick an EU region (for example Frankfurt).
2. Open **SQL Editor**, paste the whole of [`supabase/setup.sql`](supabase/setup.sql) and click **Run**.
3. Go to **Project Settings → API** and keep this tab open. You'll need the **Project URL** and the **service_role / secret key**.

> The secret key gives full access to your database. Only paste it into Vercel, never anywhere public.

### 2. Deploy your server (Vercel)

1. Click this button. It copies this project to your GitHub and deploys the `server` folder:

   [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FKarnan-1%2Fmail-tracker&root-directory=server&project-name=mail-tracker&repository-name=mail-tracker&env=SUPABASE_URL,SUPABASE_SERVICE_KEY&envDescription=From%20Supabase%20%3E%20Project%20Settings%20%3E%20API&envLink=https%3A%2F%2Fgithub.com%2FKarnan-1%2Fmail-tracker%23set-it-up)

2. When asked, paste `SUPABASE_URL` (the Project URL) and `SUPABASE_SERVICE_KEY` (the secret key).
3. When it finishes, open your new address, for example `https://mail-tracker-yourname.vercel.app`. A status page shows what's connected.
4. **Phone alerts (optional):**
   - The status page shows two ready-made keys, `VAPID_PUBLIC` and `VAPID_PRIVATE`.
   - Add both in Vercel under **Settings → Environment Variables**.
   - Then click **Redeploy** under **Deployments**.

### 3. Install the extension (Chrome)

1. Download this project: **Code → Download ZIP** at the top of this page. Unzip it and keep the folder somewhere permanent.
2. Open `chrome://extensions`, turn on **Developer mode** (top right) and click **Load unpacked**.
3. Choose the **`extension`** folder.
4. The setup page opens. Paste your Vercel address and click **Connect**.
5. Reload Gmail. Click **Compose** and you'll see **Track on** next to Send.

<img src="docs/images/setup.png" alt="Extension setup page" width="520">

**Making a tailored version for your team?** Add a file `extension/config.json` containing `{ "server": "https://your-address.vercel.app" }` before you share the folder. The extension then connects automatically, with no setup step.

**Test it:** send yourself an email at another address and open it there, ideally on your phone. Within a minute you get an alert and a green tick.

## Phone and iPad

Your server also hosts a mobile app at `https://your-address.vercel.app/app/`. On phones it shows a list, and tapping an email opens its timeline. On iPad and larger screens it shows a two-pane layout.

<table>
<tr>
<td width="25%"><img src="docs/images/app-phone.png" alt="Phone list"></td>
<td width="25%"><img src="docs/images/app-phone-detail.png" alt="Phone detail"></td>
<td width="50%"><img src="docs/images/app-ipad.png" alt="iPad two-pane layout"></td>
</tr>
</table>

- **Android:**
  1. In the extension, open **Open panel → Phone and iPad** and scan the QR code.
  2. In Chrome's menu, tap **Add to Home screen**.
  3. In the app, go to **Settings → Turn on alerts**.
- **iPad and iPhone:**
  1. Open the link in Safari, tap **Share**, then **Add to Home Screen**.
  2. Open the installed app and paste your key (from **Open panel → Settings → Copy key**).
  3. Go to **Settings → Turn on alerts**. Apple only allows alerts for apps added to the Home Screen.

> Emails sent from the Gmail **app** on a phone can't be tracked, because Gmail's apps don't allow extensions. The phone app is for *seeing* opens and getting alerts. Tracked emails are sent from Gmail in Chrome on your computer.

## Optional: Sign in with Google

By default, the extension creates a private key on your computer. Google sign-in is an alternative: there's nothing to copy between devices, and nothing to lose if you reinstall. It only uses your name and email address, never your inbox.

1. **Google Cloud Console** → APIs & Services:
   - Under **OAuth consent screen**, choose External and add the `email`, `profile` and `openid` scopes.
   - Under **Credentials**, choose **Create OAuth client ID** → Web application.
   - Authorized redirect URI: `https://YOUR-PROJECT.supabase.co/auth/v1/callback`
2. **Supabase:**
   - Under **Authentication → Sign In / Providers → Google**, turn it on and paste the Client ID and Secret.
   - Under **Authentication → URL Configuration → Redirect URLs**, add:
     - `https://your-address.vercel.app/app/**`
     - the extension address shown on the extension's setup page, under "Setting up Google sign-in on your server?"
3. **Vercel:**
   - Add `SUPABASE_ANON_KEY` (your Supabase publishable / anon key).
   - Add `OWNER_PEPPER` (any long random text).
   - Redeploy.
4. In the extension's setup page, click **Sign in with Google**. On your phone, choose **Sign in with Google** in the app.

## Privacy

The short version:

- No IP addresses and no raw browser data are stored.
- City and country can be switched off.
- Everything auto-deletes after 90 days (adjustable).
- Recipients can opt out at `your-address/optout/`.
- You can export or erase everything at any time.

<img src="docs/images/optout.png" alt="Recipient opt-out page" width="480">

The full details, including how this maps to the GDPR, are in **[PRIVACY.md](PRIVACY.md)**.

## Good to know

- **Gmail recipients:** Google loads images through its own proxy, so you get the open time but not their device or location.
- **Apple Mail:** Mail Privacy Protection can preload images, so some emails show as opened right away.
- **Works alongside** other trackers such as Mailsuite. If both are on, the email simply carries two invisible images.
- **Gmail changes its page** from time to time. If the Track button disappears after a Gmail update, please [open an issue](https://github.com/Karnan-1/mail-tracker/issues).

## Project structure

```
extension/   Chrome extension: Gmail button, ticks, side panel, popup, setup page
server/      Vercel server: tracking image, link redirects, API, mobile app (app/), opt-out page (optout/)
supabase/    setup.sql, the one-file database setup
docs/        screenshots
```

## Support

Mail Tracker is free and always will be. If it saves you a few anxious refreshes, you can say thanks with a coffee:

<a href="https://buymeacoffee.com/madebygoutham"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy me a coffee"></a>

Ideas, bugs and pull requests are welcome in [Issues](https://github.com/Karnan-1/mail-tracker/issues).

## Credits

Designed and built by **Goutham Shibulal**, [MADE by Goutham](https://madebygoutham.space). The QR codes use [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT).

Not affiliated with Google. Gmail is a trademark of Google LLC.

## License

[MIT](LICENSE). Use it, change it, make your own tailored version.
