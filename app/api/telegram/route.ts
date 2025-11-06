import { NextRequest, NextResponse } from 'next/server';
import { toFile } from 'openai/uploads';
import { ensureUser, listNextTasks, listTodaysTasks, markTaskDone, saveTasks, snoozeTask } from '@/lib/task-service';
import { extractTasksFromText } from '@/lib/task-parser';
import { downloadFile, fetchFile, sendMessage } from '@/lib/telegram';
import { parseCommand } from '@/lib/command-parser';
import { getOpenAI } from '@/lib/openai';
import { logger } from '@/lib/logger';
import { DateTime } from 'luxon';
import { IST_ZONE } from '@/lib/time';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function formatTasks(tasks: Array<{ title: string; dueAt: Date; tags: string[]; priority: string }>) {
  if (!tasks.length) return 'You have no tasks scheduled. ✅';
  return tasks
    .map((task, index) => {
      const due = DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('dd MMM, hh:mm a');
      const tags = task.tags.length ? ` • ${task.tags.map((tag) => `#${tag}`).join(' ')}` : '';
      const priority = task.priority === 'high' ? ' ⏰' : '';
      return `${index + 1}. ${task.title}${priority}\n   Due: ${due}${tags}`;
    })
    .join('\n');
}

async function transcribeVoice(fileId: string): Promise<string> {
  const file = await fetchFile(fileId);
  const audio = await downloadFile(file.file_path);
  const buffer = Buffer.from(audio);
  const openai = getOpenAI();
  const transcription = await openai.audio.transcriptions.create({
    model: 'gpt-4o-mini-transcribe',
    file: await toFile(buffer, 'voice.ogg', { type: 'audio/ogg' })
  });
  return transcription.text;
}

async function handleCommand(text: string, userId: string, chatId: number) {
  const command = parseCommand(text.trim());
  switch (command.type) {
    case 'next': {
      const tasks = await listNextTasks(userId, 5);
      await sendMessage(chatId, `<b>Next up</b>\n${formatTasks(tasks)}`);
      return true;
    }
    case 'today': {
      const tasks = await listTodaysTasks(userId);
      await sendMessage(chatId, `<b>Today</b>\n${formatTasks(tasks)}`);
      return true;
    }
    case 'done': {
      const task = await markTaskDone(userId, command.index);
      if (!task) {
        await sendMessage(chatId, 'Could not find that task.');
        return true;
      }
      await sendMessage(chatId, `Marked as done ✅\n${task.title}`);
      return true;
    }
    case 'snooze': {
      const task = await snoozeTask(userId, command.index, command.minutes);
      if (!task) {
        await sendMessage(chatId, 'Could not find that task.');
        return true;
      }
      const due = DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('hh:mm a, dd MMM');
      await sendMessage(chatId, `Snoozed ⏰\n${task.title}\nNew time: ${due}`);
      return true;
    }
    case 'add': {
      const tasks = await extractTasksFromText(command.payload);
      if (!tasks.length) {
        await sendMessage(chatId, 'I could not understand the task. Try rephrasing.');
        return true;
      }
      const created = await saveTasks(userId, tasks);
      for (const task of created) {
        const due = DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('dd MMM, hh:mm a');
        await sendMessage(chatId, `Task added: ${task.title} — ${due} ✅`);
      }
      return true;
    }
    default:
      return false;
  }
}

async function handleQuickIntent(text: string, userId: string, chatId: number) {
  const lowered = text.toLowerCase();
  if (lowered.includes("what's next") || lowered.includes('what is next')) {
    const tasks = await listNextTasks(userId, 3);
    await sendMessage(chatId, `<b>Next up</b>\n${formatTasks(tasks)}`);
    return true;
  }

  if (lowered.includes('show me my tasks for today') || lowered.includes("today's tasks")) {
    const tasks = await listTodaysTasks(userId);
    await sendMessage(chatId, `<b>Today</b>\n${formatTasks(tasks)}`);
    return true;
  }

  return false;
}

export async function POST(req: NextRequest) {
  try {
    const update = await req.json();
    const message = update.message ?? update.edited_message;
    if (!message) {
      return NextResponse.json({ ok: true });
    }

    const chatId = message.chat.id;
    const from = message.from;
    if (!from) {
      return NextResponse.json({ ok: true });
    }

    if (!process.env.DATABASE_URL) {
      logger.error('DATABASE_URL not configured');
      await sendMessage(message.chat.id, 'Storage is not configured yet. Please try again later.');
      return NextResponse.json({ ok: true });
    }

    const user = await ensureUser(
      from.id,
      from.username,
      from.first_name,
      from.last_name
    );

    let text: string | undefined = message.text ?? message.caption;

    if (!text && message.voice) {
      try {
        text = await transcribeVoice(message.voice.file_id);
      } catch (error) {
        logger.error({ error }, 'Voice transcription failed');
        const reason =
          error instanceof Error && error.message.includes('OPENAI_API_KEY')
            ? 'OpenAI credentials are missing. Please contact the administrator.'
            : 'I could not transcribe that voice note. Please try again.';
        await sendMessage(chatId, reason);
        return NextResponse.json({ ok: true });
      }
    }

    if (!text) {
      await sendMessage(chatId, 'Please send me a task or command.');
      return NextResponse.json({ ok: true });
    }

    if (text.startsWith('/')) {
      const handled = await handleCommand(text, user.id, chatId);
      if (!handled) {
        await sendMessage(chatId, 'Command not recognised.');
      }
      return NextResponse.json({ ok: true });
    }

    const handledQuick = await handleQuickIntent(text, user.id, chatId);
    if (handledQuick) {
      return NextResponse.json({ ok: true });
    }

    let tasks;
    try {
      tasks = await extractTasksFromText(text);
    } catch (error) {
      logger.error({ error }, 'Task extraction failed');
      const messageText =
        error instanceof Error && error.message.includes('OPENAI_API_KEY')
          ? 'Task intelligence is not configured yet. Please contact the administrator.'
          : 'I could not understand that. Try rephrasing or adding more details.';
      await sendMessage(chatId, messageText);
      return NextResponse.json({ ok: true });
    }
    if (!tasks.length) {
      await sendMessage(chatId, "I couldn't find any tasks in that. Try being a bit more specific.");
      return NextResponse.json({ ok: true });
    }

    const created = await saveTasks(user.id, tasks);
    for (const task of created) {
      const due = DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('dd MMM, hh:mm a');
      const emoji = task.priority === 'high' ? '⏰' : '✅';
      await sendMessage(chatId, `Task added: ${task.title} — ${due} ${emoji}`);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error({ error }, 'Failed to process telegram update');
    return NextResponse.json({ ok: true });
  }
}
