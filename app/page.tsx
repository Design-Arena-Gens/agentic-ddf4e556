import { prisma } from '@/lib/prisma';
import { DateTime } from 'luxon';
import { IST_ZONE } from '@/lib/time';

export const dynamic = 'force-dynamic';

async function getData() {
  if (!process.env.DATABASE_URL) {
    return [];
  }

  const [users, tasks] = await Promise.all([
    prisma.user.findMany(),
    prisma.task.findMany({ where: { status: 'open' }, orderBy: { dueAt: 'asc' } })
  ]);

  const grouped = tasks.reduce<Record<string, typeof tasks>>((acc, task) => {
    const list = acc[task.userId] ?? [];
    list.push(task);
    acc[task.userId] = list;
    return acc;
  }, {});

  return users.map((user) => {
    const userTasks = grouped[user.id] ?? [];
    return {
      id: user.id,
      name: user.firstName ?? user.username ?? `User ${user.telegramId}`,
      username: user.username,
      telegramId: user.telegramId,
      tasks: userTasks.slice(0, 5).map((task) => ({
        id: task.id,
        title: task.title,
        dueAt: DateTime.fromJSDate(task.dueAt).setZone(IST_ZONE).toFormat('dd MMM yyyy, hh:mm a'),
        priority: task.priority,
        tags: task.tags,
        status: task.status
      })),
      openCount: userTasks.length
    };
  });
}

export default async function Page() {
  const users = await getData();

  return (
    <div className="space-y-8">
      <section className="card">
        <div className="badge">Telegram Task Bot</div>
        <h1 style={{ fontSize: '2rem', marginTop: '0.6rem' }}>Task Overview</h1>
        <p style={{ opacity: 0.7 }}>Monitor open tasks, latest captures, and upcoming reminders.</p>
      </section>

      {users.map((user) => (
        <section key={user.id} className="card">
          <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div>
              <h2 style={{ margin: 0 }}>{user.name}</h2>
              <p style={{ opacity: 0.6 }}>@{user.username ?? 'unknown'} • {user.openCount} open tasks</p>
            </div>
            <span style={{ opacity: 0.5 }}>telegram: {user.telegramId}</span>
          </header>
          <table>
            <thead>
              <tr>
                <th>Task</th>
                <th>Due</th>
                <th>Priority</th>
                <th>Tags</th>
              </tr>
            </thead>
            <tbody>
              {user.tasks.map((task) => (
                <tr key={task.id}>
                  <td>{task.title}</td>
                  <td>{task.dueAt}</td>
                  <td className={task.priority === 'high' ? 'priority-high' : ''}>{task.priority}</td>
                  <td>{task.tags.map((tag) => `#${tag}`).join(' ')}</td>
                </tr>
              ))}
              {!user.tasks.length && (
                <tr>
                  <td colSpan={4} style={{ opacity: 0.5 }}>
                    No open tasks.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      ))}

      {!users.length && (
        <section className="card">
          <p style={{ opacity: 0.6 }}>No users yet. Configure the Telegram webhook to start capturing tasks.</p>
        </section>
      )}
    </div>
  );
}
