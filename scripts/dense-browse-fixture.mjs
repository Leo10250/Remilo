// Emit a legacy JSON backup that remains readable by both baseline and current builds.
// Every entry is synthetic and uses No alert, so importing the fixture never rings.
const [date] = process.argv.slice(2);
const base = Date.parse(`${date}T00:00:00Z`);
if (
  !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ||
  !Number.isFinite(base) ||
  new Date(base).toISOString().slice(0, 10) !== date
) {
  console.error('Usage: node scripts/dense-browse-fixture.mjs YYYY-MM-DD');
  process.exit(1);
}

const day = 86_400_000;
const reminders = [];
const history = [];
for (let index = 1; index <= 150; index++) {
  const number = String(index).padStart(3, '0');
  for (const view of ['Agenda', 'History']) {
    const completed = view === 'History';
    const id = `dense-${view.toLowerCase()}-${number}`;
    const target = completed ? base - day - index * 60_000 : base + index * 300_000;
    reminders.push({
      id,
      title: `Synthetic ${view} ${number}`,
      eventStartMs: target,
      eventEndMs: target + 1_800_000,
      dueAtMs: target,
      createdAtMs: base - 2 * day,
      completed,
      notes: '',
      listName: index % 2 ? 'Synthetic Work' : 'Synthetic Personal',
      mode: 'None',
      alarmAtMs: target,
      allDay: false,
      zoneId: 'UTC',
      dueLinked: true,
      alarmLinked: true,
      sound: 'remilo',
      vibration: false,
    });
    if (completed) history.push({ id: `done-${id}`, reminderId: id, kind: 'Done', atMs: target });
  }
}
console.log(JSON.stringify({ format: 'Remilo', version: 1, reminders, history }));
