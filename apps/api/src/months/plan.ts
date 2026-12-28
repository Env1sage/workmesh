import {
  addDays, addMonths, APPROVAL_LEAD_DAYS, PLATFORM_LABELS,
  type DeliverableDto, type DeliverableKind, type Responsibility, type Workflow,
} from '@workmesh/contracts';

export const LISTS = {
  Calendar: 'simple', Design: 'publishing', Video: 'publishing', Writing: 'publishing', Reporting: 'simple',
} as const satisfies Record<string, Workflow>;
export type ListName = keyof typeof LISTS;

export interface PlanInput {
  month: string;
  today: string;
  /** Staggers posting days, so clients with the same number of posts do not all post on the same days. */
  clientPosition: number;
  team: Partial<Record<Responsibility, string[]>>;
  deliverables: DeliverableDto[];
}
export interface PlannedTask {
  list: ListName;
  title: string;
  startDate: string | null;
  dueDate: string;
  publishDate: string | null;
  platform: DeliverableDto['platform'];
  assigneeIds: string[];
}

interface Step {
  title: string;
  by: Responsibility;
  days: [number, number];
  onlyIf?: 'agencyWrites' | 'clientWrites';
}

/** The agency's monthly cycle, from the "IJ Mindmap" sheet. Days fall in the month before posting. */
const CALENDAR_STEPS: Step[] = [
  { title: 'Competitor & industry research', by: 'strategy', days: [5, 8] },
  { title: 'Run the theme for the month by the client', by: 'servicing', days: [5, 8], onlyIf: 'agencyWrites' },
  { title: "Collect the month's content from the client", by: 'servicing', days: [10, 12], onlyIf: 'clientWrites' },
  { title: 'Choose content pillars and topics after theme approval', by: 'content', days: [10, 12] },
  { title: 'Check that recurring pieces are in place', by: 'content', days: [10, 12] },
  { title: 'Look up trending topics', by: 'content', days: [10, 12] },
  { title: 'Look up references for each pillar & topic', by: 'content', days: [10, 12] },
  { title: 'Make calendar based on posts finalised', by: 'content', days: [10, 12] },
  { title: 'Write creative copy for each post', by: 'content', days: [10, 14] },
  { title: 'Internal calendar approval', by: 'servicing', days: [14, 15] },
  { title: 'Write captions for the posts', by: 'captions', days: [14, 15] },
  { title: 'Client calendar approval', by: 'servicing', days: [15, 18] },
  { title: 'Assign posts to designers', by: 'briefing', days: [20, 25] },
  { title: 'Send first 4–5 posts to the client', by: 'servicing', days: [26, 27] },
];

const MAKERS: Record<DeliverableKind, { list: ListName; by: Responsibility }> = {
  post: { list: 'Design', by: 'design' },
  video: { list: 'Video', by: 'video' },
  written: { list: 'Writing', by: 'content' },
};

const GOLDEN = 0.618034;

const on = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;

function postingDays(month: string, today: string) {
  const days: string[] = [];
  for (let day = `${month}-01`; day.startsWith(month); day = addDays(day, 1)) {
    if (day > today && ![0, 6].includes(new Date(day).getUTCDay())) days.push(day);
  }
  return days;
}

export function planMonth({ month, today, clientPosition, team, deliverables }: PlanInput): PlannedTask[] {
  const people = (by: Responsibility) => team[by] ?? [];
  const writer = people('content').length ? 'agencyWrites' : 'clientWrites';
  const step = (list: ListName, title: string, by: Responsibility, startDate: string, dueDate: string): PlannedTask => ({
    list, title, startDate, dueDate, publishDate: null, platform: null, assigneeIds: people(by),
  });

  const before = addMonths(month, -1);
  const after = addMonths(month, 1);
  const calendar = CALENDAR_STEPS
    .filter((s) => people(s.by).length && (!s.onlyIf || s.onlyIf === writer))
    .map((s) => step('Calendar', s.title, s.by, on(before, s.days[0]), on(before, s.days[1])));

  const reporting = people('boost').length
    ? [
        ...[7, 14, 21, 28].map((day, i) => step('Reporting', `Track posts and boost: week ${i + 1}`, 'boost', on(month, day - 6), on(month, day))),
        step('Reporting', 'Monthly analytics report', 'boost', on(after, 1), on(after, 5)),
        step('Reporting', 'Review report and share action plan', 'servicing', on(after, 5), on(after, 8)),
      ]
    : [];

  const days = postingDays(month, today);
  const work = deliverables.flatMap(({ name, kind, platform, quantity }, index) => {
    const phase = ((clientPosition + index) * GOLDEN) % 1;
    const { list, by } = MAKERS[kind];
    const label = platform ? `${PLATFORM_LABELS[platform]} ${name.toLowerCase()}` : name;
    return Array.from({ length: days.length ? quantity : 0 }, (_, i): PlannedTask => {
      const publishDate = days[Math.floor(((i + phase) * days.length) / quantity)]!;
      const due = addDays(publishDate, -APPROVAL_LEAD_DAYS);
      return {
        list, platform, publishDate, startDate: null,
        title: quantity > 1 ? `${label} ${i + 1}` : label,
        dueDate: due < today ? today : due,
        assigneeIds: people(by).length === 1 ? people(by) : [],
      };
    });
  });

  return [...[...calendar, ...reporting].filter((t) => t.dueDate >= today), ...work];
}
