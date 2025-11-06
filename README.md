# Telegram Task Assistant

Task-focused Telegram bot deployed on Vercel. It accepts text or voice messages, extracts actionable tasks using OpenAI, stores them in Postgres via Prisma, and delivers reminders plus a daily digest at 8:00 AM IST.

## Features

- Understands free-form text and voice notes (via Whisper / GPT-4o transcription).
- Detects title, tags, due date/time, and priority using LLM task extraction.
- Stores tasks (title, due time, tags, priority, status) with Prisma/PostgreSQL.
- Supports quick commands: `/add`, `/next`, `/today`, `/done <n>`, `/snooze <n> <duration>`.
- Sends early reminder (30 minutes prior) and on-time reminder for every task.
- Pushes a daily digest every morning at 08:00 IST.
- Lightweight dashboard (`/`) to inspect captured tasks per Telegram user.

## Getting Started

### Environment Variables

Create a `.env.local` (and set the same values on Vercel):

```
DATABASE_URL=postgresql://USER:PASSWORD@HOST:PORT/DB
TELEGRAM_BOT_TOKEN=123456789:your-bot-token
OPENAI_API_KEY=sk-...
CRON_SECRET=optional-shared-secret
```

- `DATABASE_URL`: any Postgres instance Prisma can reach (Neon, Supabase, Vercel Postgres, etc.).
- `TELEGRAM_BOT_TOKEN`: BotFather token.
- `OPENAI_API_KEY`: used for task extraction + voice transcription.
- `CRON_SECRET`: optional shared secret to secure cron endpoints; set the same header when calling locally.

### Install & Migrate

```bash
npm install
npm run prisma:generate
npm run prisma:push
```

### Local Development

```bash
npm run dev
```

Expose your dev server and register the Telegram webhook:

```bash
TELEGRAM_URL="https://your-ngrok-url/api/telegram"
curl -X POST "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"'"$TELEGRAM_URL"'"}'
```

### Cron Endpoints

- `/api/reminders` — invoke every minute to deliver early + on-time reminders.
- `/api/daily-digest` — invoke daily at 02:30 UTC (08:00 IST).

When `CRON_SECRET` is set, include header `x-cron-secret: <value>`.

Use Vercel Cron (Project Settings → Cron Jobs) or an external scheduler (e.g. QStash, GitHub Actions) to hit these endpoints on the required cadence.

### Telegram Commands & Intents

| Command / Intent        | Description                                    |
| ----------------------- | ---------------------------------------------- |
| `/add {text}`           | Force task extraction for the provided text.   |
| `/next` or "What's next?" | Lists the next 3–5 upcoming tasks.             |
| `/today` or "Show me my tasks for today" | Lists all open tasks due today.      |
| `/done {n}`             | Marks task `n` (from current `/next` order) done. |
| `/snooze {n} {2h/30m}`  | Delays task `n` by the given duration.         |

Voice notes are auto-transcribed (`gpt-4o-mini-transcribe`) before extraction.

### Dashboard

Visit `/` to view users and recent open tasks. Useful for debugging and manual checks.

## Deployment

1. `npm run build`
2. `vercel deploy --prod --yes --token $VERCEL_TOKEN --name agentic-ddf4e556`
3. Wait a few seconds, then verify with `curl https://agentic-ddf4e556.vercel.app`

Ensure the Postgres database and environment variables are configured in the Vercel project before deploying.

## Notes

- Times are stored and displayed in IST by default.
- Early reminders trigger ~30 minutes before due time.
- If no tasks are due, the daily digest sends a "You are all caught up" message.
- Extend `lib/task-parser.ts` to tweak tagging/priority heuristics or fallback guesses.
