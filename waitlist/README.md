# VoiceAp UG — Waitlist page

A one-page site where UG students and staff join the waitlist. Sign-ups are saved in a **Google Sheet that you own**. It costs nothing to run.

```
waitlist/
├── index.html                  ← the page (all CSS and JS inside)
└── google-apps-script/Code.gs  ← the code that saves sign-ups into your Google Sheet
```

Until you complete step 1, the page runs in **demo mode**. A yellow notice shows, and sign-ups are only saved in that one browser.

---

## 1. Connect the Google Sheet (about 10 minutes)

1. Go to <https://sheets.new> and create a sheet named **VoiceAp UG waitlist**. Use a personal or project Google account you control, not a shared one.
2. In the sheet, open **Extensions → Apps Script**.
3. Delete the sample code, paste in everything from `google-apps-script/Code.gs`, and click **Save**.
4. Click **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**. This lets the public page send sign-ups to the script. People still can't read the sheet.
5. Click **Deploy**, approve the permissions Google asks for (it's your own script), and copy the **Web app URL**. It ends in `/exec`.
6. Check it works: open that URL in your browser. You should see `{"ok":true,"service":"VoiceAp UG waitlist"}`.
7. Open `index.html`, find this line near the bottom, and paste your URL between the quotes:
   ```js
   const SUBMIT_URL = "";
   ```
8. Open the page, submit a test sign-up, and check that a new row appears in the **Waitlist** tab of your sheet. Then delete the test row.

> If you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the same URL keeps working.

## 2. Put it online (free)

Pick one:

- **Netlify Drop** (easiest): go to <https://app.netlify.com/drop> and drag the `waitlist` folder onto the page. You get a link straight away, and you can add your own domain later.
- **Cloudflare Pages** or **Vercel**: create a project and upload the `waitlist` folder.
- **GitHub Pages**: push the repository to GitHub and serve the `waitlist` folder.

When you buy a domain (e.g. `voiceap.app`), point it at whichever host you chose.

## 3. Using it in interviews

Add `?src=` to the link to record where each sign-up came from. It appears in the **Source** column of the sheet.

| Use | Link example |
|-----|--------------|
| Interview number 7 | `https://your-site/?src=interview-07` |
| Poster in Volta Hall | `https://your-site/?src=poster-volta` |
| A hall WhatsApp group | `https://your-site/?src=wa-akuafo` |

At the end of each interview, hand over your phone with that person's link, or show a QR code of it. Note in your interview notes whether they actually signed up. That answers question 28 in the [interview guide](../docs/research/interview-guide.md).

You can make QR codes with any free QR generator. Make one per hall poster so you can see which halls respond.

## 4. What the sheet records

| Column | Notes |
|--------|-------|
| Joined at | Date and time |
| Email | Lower-cased. Each email is saved only once |
| UG email? | `yes` if it ends in `@st.ug.edu.gh` or `@ug.edu.gh`. A high share of `no` means many students can't use their UG email, so you'll need a backup way to verify them |
| First name, Affiliation, Level, Hall / hostel | What they entered |
| Would use it for | Their own words, useful for marketing copy |
| Ambassador? | Your list of possible hall ambassadors |
| Source | From the `?src=` link |

## 5. Privacy and safety

- The sheet holds personal data. Keep it private, and share it only with people who need it.
- The page promises people can ask for their details to be deleted. Set up a contact email (e.g. `hello@` on your domain) and **replace the footer sentence "email us at the address on our launch page" with that real address** before you share the link.
- Delete the sheet, or move the data into the real app, after launch. Don't keep it forever.
- The footer says VoiceAp UG is independent and not endorsed by the University of Ghana. Keep that until you have a formal agreement with UG.
- Built-in spam protection: a hidden field that bots fill in (their entries are dropped), duplicate-email checks, and protection against spreadsheet formula injection. If spam becomes a problem, add Cloudflare Turnstile.

## 6. Known limits

- Google Apps Script doesn't let the page read its reply, so the page shows "You're on the list" whenever the request leaves the phone. A genuine server error could therefore go unnoticed. Check the sheet after your first few real sign-ups.
- There's no live "X people have joined" counter. Add one only once the numbers are real.
- The hall suggestions in the form are a starting list. Students can type any hall or hostel. Correct or extend the list in `index.html` (search for `datalist`).
