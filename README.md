# 🎓 College-Planner

**Turn a UC San Diego degree audit into a 4-year course plan, with prerequisite checks for 1,600+ courses.**

### [▶ Try it here](https://ucsd-college-planner.netlify.app)

![The 4-year plan view](screenshots/plan.png)

![The degree audit view](screenshots/audit.png)

--- 

## Why I built it 

I built this for a friend at UC San Diego who was struggling to plan his classes. The university's website shows your degree audit, but it doesn't have a planner that spans multiple quarters and years. That made it hard for him to put his classes in the right order around prerequisites and make sure he'd graduate on time. 

College Planner takes his audit and lays out every remaining course across his quarters, warning him when a class comes before its prerequisites. 

## What it does 

- **Reads your degree audit.** Upload the PDF you save from TritonLink, and the planner pulls out what you've finished, what's in progress, and what's still required.
- **Builds a quarter-by-quarter plan.** Drag the courses you still need into any quarter, for first-year or transfer students, over 2 to 6 years.
- **Checks prerequisites.** Every course is checked against the UC San Diego catalog. If you plan a class before its prerequisite, it warns you right on the card.
- **Track progress.** See how many of your 180 units are completed, in progress, and planned.
- **Saves your plan privately.** Sign in with Google or email, and your plan syncs to your account. Only you can see it.

## Built with 

HTML, CSS, and JavaScript ⋅ pdf.js (reads the audit in the browser) ⋅ Firebase Authentication and Firestore (sign-in and saving) ⋅ Netlify (hosting) 

# How I built it 

The first version used an LLM to read the degree audit. To make the public site free and private, I replaced it with a rule-based parser that runs entirely in the browser. It uses the position of each line of text on the PDF to tell requirements, sub-requirements, and courses apart, so the audit never leaves the student's computer, and no name or student number is saved. 

The prerequisite data for 1,600+ courses was collected from the UC San Diego General Catalog and sorted automatically. 

I designed the product and its rules, built it with AI-assisted coding, and tested it on real degree audits. 

## Privacy 

- The audit PDF is read in your browser and never uploaded.
- Saved plans live at `plans/{your user id}` in Firestore, and the database rules (`firestore.rules`) only let you read or change your own plan.
- The Firebase settings in `config.js` are public by design. Access is controlled by the rules.

## Files 

| File | What it's for | 
|---|---| 
| `index.html` | The app, with the UC San Diego course and prerequisite data built in | 
| `parser.js` | Reads the degree audit PDF in the browser using fixed rules | 
| `config.js` | Public Firebase web settings |
| `firestore.rules` | Keeps each person's plan private |

--- 

*A free student project. Not affiliated with or endorsed by UC San Diego. Always confirm your plan with an academic advisor.*

Made by [Angelyne Susanto](https://github.com/angelynes) ⋅ [LinkedIn](https://www.linkedin.com/in/angelyne-susanto/)
