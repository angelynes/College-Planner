# College Planner: free public website (Firebase + Netlify)

The website itself is the **college-planner-site** folder next to this one. That's the folder you upload to Netlify. It holds three files:

| File | What it is |
|---|---|
| `index.html` | The app, with the UCSD prerequisite and course title data built in |
| `parser.js` | Reads the degree audit PDF in the student's browser, using fixed rules |
| `config.js` | Connects the site to the Firebase project "College Planner Assistant" |

This folder (web-version) only holds notes and setup files. Its `supabase` folder is from an earlier plan and isn't used anymore.

## How it's set up

- **Sign-in:** Firebase Authentication, with Google and with email + password.
- **Saving:** Firestore. Each person's plan is stored at `plans/{their user id}`. The rules in `firebase/firestore.rules` let only that person read or write it. The same rules are already published in the Firebase console.
- **Hosting:** Netlify. Upload the college-planner-site folder at app.netlify.com/drop, or under your site's **Deploys** tab.

## When you upload a new version

In Netlify, open the site, go to **Deploys**, and drag the college-planner-site folder onto the page.

## If you change the site's web address

In Firebase, go to **Authentication → Settings → Authorized domains** and add the new address. Otherwise Google sign-in is refused there.

## Free plan limits to know

- **Google sign-in and email + password** have no meaningful daily limit on the free plan.
- **Passwordless email links aren't used** on purpose: Firebase's free plan only sends 5 of those a day.
- **Firestore's free plan** allows tens of thousands of reads and writes per day, which is plenty for a group of friends.

## Privacy

- **The audit stays on the student's computer.** It's read in their browser and never uploaded.
- **Name and student ID are never saved.**
- **Each person only sees their own data.** The database rules enforce this.
- **Students can delete everything.** Settings → **Delete my account and data** removes their saved plan and their login.
