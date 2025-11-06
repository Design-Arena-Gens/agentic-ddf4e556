import { NextRequest, NextResponse } from 'next/server';
import {
  markEarlyReminderSent,
  markReminderSent,
  openTasksForEarlyReminder,
  openTasksForReminder
} from '@/lib/task-service';
import { sendMessage } from '@/lib/telegram';
import { DateTime } from 'luxon';
import { IST_ZONE } from '@/lib/time';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const secret = req.headers.get('x-cron-secret');
    if (process.env.CRON_SECRET && secret !== process.env.CRON_SECRET) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    if (!process.env.DATABASE_URL) {
      logger.error('DATABASE_URL not configured');
      return NextResponse.json({ ok: false, reason: 'database not configured' });
    }

    const early = await openTasksForEarlyReminder(1);
    for (const task of early) {
      const due = DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('hh:mm a, dd MMM');
      await sendMessage(task.user.telegramId, `⏰ Reminder in 30m\n${task.title}\nWhen: ${due}`);
      await markEarlyReminderSent(task.id);
    }

    const dueSoon = await openTasksForReminder(1);
    for (const task of dueSoon) {
      const due = DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('hh:mm a, dd MMM');
      await sendMessage(task.user.telegramId, `⏰ It's time!\n${task.title}\nDue now: ${due}`);
      await markReminderSent(task.id);
    }

    return NextResponse.json({ ok: true, early: early.length, dueSoon: dueSoon.length });
  } catch (error) {
    logger.error({ error }, 'reminder cron failed');
    return NextResponse.json({ ok: true });
  }
}
