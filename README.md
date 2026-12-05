# Clarity — Professional Planner

A calm, neumorphic planner with a soft-grey, monochrome palette, Manrope
typography, section-based navigation, and a built-in assistant called **Nova**.
It runs **entirely in the browser** — no server, database, account, or install.

## Features

- **Section navigation** — Overview, Reminders, Pending, Study, Review,
  Upcoming, Community, Personal space, and Profile. Tabs switch windows and
  update the URL hash, so sections can be linked and bookmarked.
- **Tasks** with title, notes, priority (High / Medium / Low), urgency,
  category (Work, Personal, Study, Health, Finance, Other), mandatory flag,
  due date, reminder time, estimated duration, and subtasks.
- **Reminders** for everything due in the next two weeks, with overdue flags.
- **This week** strip with a task count for each day — click a day to filter.
- **Upcoming commitments** grouped by month, with an Overdue group.
- **Current activity bar** showing a running focus session, the next task, or
  an all-clear message.
- **Nova assistant** using the browser's Web Speech API:
  - speak commands, hear replies
  - add, complete, delete and list tasks
  - "What's due this week?", "Plan my day", "What's coming up?"
  - typed command box as a fallback
- **Optional AI** — connect any OpenAI-compatible chat endpoint in Settings
  for free-form planning and conversation.
- **Study mode** with focus/break timer, session tracking, and study-note
  photos (resized and compressed in the browser, up to 8, with a lightbox).
- **Profile** with display name, focus word, avatar symbol, interests, aura
  level and points, stats, and a text-size control (Standard / Large / XL).
- **Community preview** with a local feed (post, like, delete), study jams
  (create, join, leave), interest group chips, and room-based group chat.
  Everything is stored on this device until a backend is connected.
- **Personal space** with a daily mood check-in, a 4-4-4 breathing exercise,
  a private journal, a supportive Nova chat, and a crisis-support notice.
- **Aura points** earned from completed tasks, focus minutes, journal entries,
  and community posts, with levels from Calm to Radiant.
- **Browser notifications** for scheduled reminder times.
- **Phone-friendly layout** — responsive grids, touch-sized targets,
  horizontally scrollable section tabs, safe input sizing, and reduced-motion
  support.
- Everything is stored in `localStorage` on your device. No account required.

> **Community is a local preview.** Posts, jams, and group chat are saved in
> your own browser only. Real multi-user sharing needs a backend or hosted
> realtime service, which a static site cannot provide on its own.

## Run it locally

The site is static, so any static server works. From this folder:

```bash
python -m http.server 8000
```

Then open <http://localhost:8000>.

> Open it through `http://localhost` (or HTTPS), not `file://`, so the
> microphone and notifications work. Browsers only allow speech input in a
> secure context.

## Deploy on GitHub Pages

1. Create a repository and push the contents of this folder to the default
   branch (for example `main`).
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select branch `main` and folder `/ (root)`, then **Save**.
5. Your planner will be live at
   `https://<your-username>.github.io/<repo-name>/`.

No build step is required. The `.nojekyll` file is included so GitHub Pages
serves the files exactly as they are.

## Nova, the assistant

Nova understands commands like:

| Say | What happens |
| --- | --- |
| "Add task prepare the report due tomorrow high priority work" | Creates the task and reads it back |
| "Remind me to call the dentist on Friday" | Creates a task due next Friday |
| "What's due this week?" | Lists tasks due in the next 7 days |
| "Plan my day" | Suggests an order based on overdue, today and high-priority work |
| "What's coming up this month?" | Summarises dated commitments |
| "Mark the report as done" | Completes the best-matching task |
| "Delete the budget task" | Removes the best-matching task |

Date phrases understood: today, tonight, tomorrow, day after tomorrow,
next week, next month, in N days/weeks, weekday names, "December 25",
"25th of December", and `YYYY-MM-DD` / `DD/MM` dates.

### Connecting an AI model

Open the gear icon (top right) and add:

- **API endpoint** — e.g. `https://api.openai.com/v1/chat/completions`
- **Model** — e.g. `gpt-4o-mini`
- **API key**

Any OpenAI-compatible endpoint works. If you prefer local processing while
running the site on your own machine, point it at Ollama:

```
Endpoint: http://localhost:11434/v1/chat/completions
Model:    llama3.2
Key:      (leave blank)
```

When no AI is configured, all task and reminder commands still work offline
using the built-in command parser. The Personal space chat is always
rule-based and stays on your device.

**Privacy note:** a key entered in Settings is stored in this browser's
`localStorage`. That is fine for personal use; do not ship a shared key on a
public deployment. For a public site, proxy the request through your own
backend instead.

## Data and privacy

Everything you enter — tasks, profile, community posts, journal entries, and
note photos — is stored in this browser's `localStorage`. Nothing is uploaded.
Clearing site data resets the planner.

| Key | Contents |
| --- | --- |
| `clarity.tasks.v1` | Tasks and subtasks |
| `clarity.study.v1` | Study sessions and timer state |
| `clarity.profile.v1` | Name, focus word, avatar, interests, text size |
| `clarity.community.v1` | Posts, study jams, group chat rooms |
| `clarity.wellbeing.v1` | Mood check-ins, journal, Nova chat |
| `clarity.notes.v1` | Study-note photos (compressed data URLs) |
| `clarity.currentView` | Last open section |

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, sections, and content |
| `styles.css` | Neumorphic design system and responsive layout |
| `app.js` | Planner logic, routing, storage, Nova, and speech |
| `favicon.svg` | Site icon |
| `.nojekyll` | Tells GitHub Pages to skip Jekyll processing |

## Browser support

- Chrome, Edge, Safari and Firefox for the planner and notifications.
- Voice input needs a Chromium-based browser or Safari. Where speech
  recognition is unavailable, the typed command box works exactly the same.
- The layout is responsive and touch-friendly down to small phone widths.
