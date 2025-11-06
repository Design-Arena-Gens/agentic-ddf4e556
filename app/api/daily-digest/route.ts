import { NextRequest, NextResponse } from 'next/server';
import { listAllUsers, tasksForDailyDigest } from '@/lib/task-service';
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

    const today = DateTime.now().setZone(IST_ZONE);
    const [tasks, users] = await Promise.all([tasksForDailyDigest(today), listAllUsers()]);

    const grouped = tasks.reduce<Record<number, typeof tasks>>((acc, task) => {
      const list = acc[task.user.telegramId] ?? [];
      list.push(task);
      acc[task.user.telegramId] = list;
      return acc;
    }, {});

    let sent = 0;
    for (const user of users) {
      const items = grouped[user.telegramId] ?? [];
      if (!items.length) {
        await sendMessage(user.telegramId, 'Good morning! You are all caught up. ✅');
        sent += 1;
        continue;
      }

      const lines = items
        .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
        .map((task, index) => {
          const due = DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('hh:mm a');
          const tags = task.tags.length ? ` • ${task.tags.map((tag) => `#${tag}`).join(' ')}` : '';
          return `${index + 1}. ${task.title}\n   ${due}${tags}`;
        })
        .join('\n');

      await sendMessage(user.telegramId, `<b>Good morning!</b>\nHere is your plan for today:\n${lines}`);
      sent += 1;
    }

    return NextResponse.json({ ok: true, count: sent });
  } catch (error) {
    logger.error({ error }, 'daily digest failed');
    return NextResponse.json({ ok: true });
  }
}
