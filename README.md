# NextGen 2027 camp

A phone-first training tracker for a 36-week no-gi BJJ competition camp. The camp runs from November 2, 2026, to the NextGen event in Toronto in July 2027.

The tracker is one HTML page. It has no build step, no account, and no server. Your records stay in your browser.

## What it does

- **Today:** the session of the day, with the exercises, the timers, and the weight to use for each lift.
- **Week:** the seven days, the weekly tasks, a sleep and energy record, and a text to copy to Notion.
- **Progress:** the training load, the body weight, the body scans, the tests, and the technical gaps.
- **More:** the body status, the full plan, the workouts, the game plan, the videos, the rules, the fuel, and the event facts.

The plan changes with four inputs: how you feel today, the status of the knee, the status of the elbow, and the permission for hard rounds. The knee has three steps: protect, return, and clear. A new device starts with the safest value of each. Thus, no jump, no lunge, no arm load, and no hard round appears before you change it.

## The program

| Phase | Weeks | Dates | Purpose |
|---|---|---|---|
| 0. Recover | 1 to 4 | November 2 to 29, 2026 | Return to training, with easy cardio and light strength |
| 1. Base | 5 to 16 | November 30 to February 21 | Build the aerobic base, and fix the safety and position problems |
| 2. Build | 17 to 28 | February 22 to May 16 | Train at match pace, and test the plan in live rounds |
| 3. Focus | 29 to 34 | May 17 to June 27 | Match simulation, with a small volume of heavy lifts |
| 4. Taper | 35 to 36 | June 28 to July 11 | Arrive fresh and sharp |

The structure follows these rules:

- Three loading weeks, then a light week. Only Weeks 16 to 19 have four, because a trip and a ramp week come before them.
- The first full week after a break is a ramp week, with 2 sets and no hard rounds.
- One hard mat day each week. Until Week 28, it is the Tuesday class, with 2 to 4 hard rounds. From Week 29, it is the match simulation on Saturday.
- Two strength days each week until Week 28, then one. From Week 9, each heavy lift starts with warm-up sets.
- One test block each 4 weeks from Week 16: the row, the pull-up, the broad jump, and the match pace.
- A gym day takes 60 minutes or less.
- The planned load of Week 35 is less than half of Week 34. The short efforts stay fast.

The event date is an assumption: Saturday, July 10, 2027. If the event moves to a different week, change `eventDate`, `PHASES`, and `PHASE_STARTS` together, because the taper must end at the event.

## Publish it with GitHub Pages

1. On GitHub, create an empty public repository with the name `nextgen-2027-camp`. Do not add a README there.
2. Open a terminal in this folder.
3. Run these commands. Replace the text in the angle brackets.

   ```
   git init -b main
   git config user.name "<GitHub user name>"
   git config user.email "<private GitHub email address>"
   git add .
   git commit -m "Add the NextGen 2027 camp tracker"
   git remote add origin https://github.com/<GitHub user name>/nextgen-2027-camp.git
   git push -u origin main
   ```

4. On GitHub, open **Settings**, then **Pages**.
5. Select **Deploy from a branch**, then **main** and **/ (root)**, and save.
6. After approximately two minutes, open `https://<GitHub user name>.github.io/nextgen-2027-camp/`.

Commits are public. GitHub gives each account a private address that ends in `users.noreply.github.com`. You can find it in **Settings**, then **Emails**.

For each later change, run `git add .`, `git commit -m "<what changed>"`, and `git push`. The page shows the new version at the next visit.

## Move your records from the old tracker

1. Open the old tracker. Go to **More**, then **Backup and sync**.
2. Tap **Select the backup text**, and copy the text.
3. Open the new tracker on the device that you use for training. Go to **More**, then **Data and settings**.
4. Open **Paste the text of a backup**, paste the text, and tap **Read the text**.
5. If you have a profile file with your coaches, places, and notes, select it under **Import**.
6. Go to **More**, then **Body status**. Set the status of the knee and the elbow.
7. Go back to **Data and settings**, and tap **Save a backup file**. Keep the file in a private place.
8. From now on, use only the new tracker. The old tracker does not receive the new records.

The records of Weeks 1 to 8 stay correct, because these weeks keep their old sessions. The new program starts in Week 9.

## Use it on a phone

- **iPhone:** open the page in Safari, tap **Share**, then **Add to Home Screen**. Do this before you import your records. The home screen app and Safari keep separate data.
- **Android:** open the page in Chrome, and select **Install app** in the menu.
- After the first visit, the page also works with no network.
- The silent switch of an iPhone also mutes the timer.
- Each device has its own records. To move them, save a backup file on one device, and import it on the other device. **Merge** keeps the records of the two.
- After an import, you can go back. In **Data and settings**, tap **Look at the copy from before the last import**.
- The page tells you when the last backup file is older than 14 days, and when the browser does not keep your data.

## Privacy

A page on GitHub Pages is public. For this reason, this folder has no personal records. Your browser and your backup files keep the names of coaches and places, your notes, the injury log, the weights, and the body scans.

A reader of the public page can still see these facts:

- the training plan, the event, and the division
- a status for one knee and one elbow, with no details
- a trip in Weeks 11 to 14, with no destination.

If you prefer to keep them private, use a private repository. GitHub Pages then requires a paid plan.

The file `.gitignore` keeps backup files, profile files, and books out of the repository. The training books are under copyright, so do not add them.

## Files

| File | Purpose |
|---|---|
| `index.html` | The page: the design, the plan, and the code |
| `sw.js` | Use with no network |
| `manifest.webmanifest`, `icons/` | The app on the home screen |
| `tests/plan.test.js` | Tests of the plan and of the data functions |
| `tests/browser_test.py` | Tests of the page in a real browser |
| `package.json` | The test command |
| `.nojekyll`, `.gitattributes`, `.gitignore` | Settings for GitHub Pages and Git |

## Change the plan

The plan is in `index.html`, in the script with the id `plan-logic`. Search for these names:

| Name | What it sets |
|---|---|
| `startDate`, `eventDate` | The first Monday and the event date |
| `PHASES`, `PHASE_STARTS` | The phases and their first weeks |
| `DELOAD`, `RAMP_W`, `TESTW`, `TRAVEL_W` | The light, ramp, test, and travel weeks |
| `SETS`, `ROUNDS`, `BURST` | The volume of the jumps, the power series, and the row bursts |
| `HARD`, `SIM` | The hard rounds in class and the match simulation |
| `FOCUS` | The class focus of each week |
| `GAPS`, `VIDEOS`, `GP` | The gaps, the video sets, and the game plan |

After a change, run the tests with Node.js 20 or later:

```
node --test
```

The browser tests need Python with Playwright and Chromium:

```
python tests/browser_test.py
```

If you change an icon or the manifest, increase the number in `VERSION` in `sw.js`. The page itself comes from the network first, so it does not need this step.

## Sources

- A. Turner and P. Comfort, *Advanced Strength and Conditioning*
- P. Tsatsouline, *The Quick and the Dead* and *The Naked Warrior*
- T. S. Grover, *Jump Attack*
- L. V. Andreato and others, [Physical and Physiological Profiles of Brazilian Jiu-Jitsu Athletes](https://pmc.ncbi.nlm.nih.gov/articles/PMC5306420/), 2017
- J. Helgerud and others, [Aerobic high-intensity intervals improve VO2max more than moderate training](https://pubmed.ncbi.nlm.nih.gov/17414804/), 2007
- L. Bosquet and others, [Effects of tapering on performance](https://pubmed.ncbi.nlm.nih.gov/17762369/), 2007
- C. Foster and others, [A new approach to monitoring exercise training](https://pubmed.ncbi.nlm.nih.gov/11708692/), 2001
- T. J. Gabbett, [The training-injury prevention paradox](https://pubmed.ncbi.nlm.nih.gov/26758673/), 2016
- IBJJF, [Rule changes 2027](https://ibjjf.com/rule-changes-2027/)

The tracker gives training rules, not medical advice. A physiotherapist decides when a joint is ready.
