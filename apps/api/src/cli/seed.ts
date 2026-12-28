import type { DeliverableDto, Responsibility } from '@workmesh/contracts';
import { Db } from '../common/db.js';
import { env } from '../common/env.js';

const TEAMS: [string, string[]][] = [
  ['Founders', ['Founder (placeholder)']],
  ['Servicing', ['Brinell', 'Kalyani', 'Swaroop', 'Sourabh']],
  ['Content', ['Brinell', 'Kalyani', 'Sourabh']],
  ['Design', ['Neha', 'Achal', 'Sanket', 'Devesh', 'Sourabh']],
  ['Video & Ads', ['Sourabh', 'Sanket', 'Achal', 'Swaroop']],
  ['Development', []],
  ['HR', []],
];

interface Seed {
  name: string;
  code: string;
  scope: string;
  team: Partial<Record<Responsibility, string>>;
  notes?: Partial<Record<Responsibility, string>>;
}
const BOOST = 'Swaroop';
const BOOST_NOTE = { boost: 'Swaroop & team' };
const planned = (person: string) => ({ strategy: person, content: person, briefing: person, captions: person });
const byClient = { strategy: 'Client', content: 'Client', captions: 'Client' };

const CLIENTS: Seed[] = [
  { name: 'Inpipe', code: 'INP', scope: '10 posts + 1 Article', team: { servicing: 'Brinell', ...planned('Brinell'), design: 'Neha', video: 'Sourabh', boost: BOOST }, notes: BOOST_NOTE },
  { name: 'TT (TalenTeam)', code: 'TT', scope: '22 posts + 2 blogs', team: { servicing: 'Kalyani', strategy: 'Brinell', content: 'Brinell', briefing: 'Brinell', design: 'Neha', video: 'Sourabh', boost: BOOST }, notes: { content: 'Social media by the client, blogs by Brinell', captions: 'Client', ...BOOST_NOTE } },
  { name: 'Tesha', code: 'TESHA', scope: '8 posts + email campaign + 2 thought leadership + DM Outreach Content', team: { servicing: 'Kalyani', ...planned('Brinell'), design: 'Achal', video: 'Sanket', boost: BOOST }, notes: BOOST_NOTE },
  { name: 'RAT / Uniflow', code: 'RAT', scope: '16 posts', team: { servicing: 'Swaroop', ...planned('Brinell'), design: 'Sanket, Devesh', video: 'Sanket' } },
  { name: 'IJ', code: 'IJ', scope: '10 posts', team: { servicing: 'Kalyani', ...planned('Kalyani'), design: 'Achal, Sanket', video: 'Achal, Sanket', boost: BOOST }, notes: BOOST_NOTE },
  { name: 'Enthral', code: 'ENT', scope: '10 SM + 2 Emailers + 1 newsletter + 1 Ebook / case study', team: { servicing: 'Swaroop', briefing: 'Kalyani', captions: 'Kalyani', design: 'Neha, Achal', video: 'Sourabh' }, notes: { strategy: 'Not applicable', content: 'Client' } },
  { name: 'Raptim', code: 'RAP', scope: '10 posts', team: { servicing: 'Swaroop', ...planned('Brinell'), design: 'Achal, Sanket', video: 'Sanket' }, notes: { content: 'Client + Brinell' } },
  { name: 'Zylog', code: 'ZYL', scope: '8 posts + OTPs', team: { servicing: 'Brinell', briefing: 'Brinell', design: 'Sourabh', video: 'Sourabh' }, notes: byClient },
  { name: 'Greenshield', code: 'GRN', scope: '8 posts + OTPs', team: { servicing: 'Brinell', briefing: 'Brinell', design: 'Sourabh', video: 'Sourabh' }, notes: byClient },
  { name: 'Composites', code: 'COMP', scope: '8 posts + OTPs', team: { servicing: 'Brinell', briefing: 'Brinell', design: 'Sourabh', video: 'Sourabh' }, notes: byClient },
  { name: 'PJP', code: 'PJP', scope: '', team: { servicing: 'Sourabh', ...planned('Sourabh'), captions: 'Kalyani', design: 'Sanket', video: 'Sanket' } },
  { name: 'Plygroup', code: 'PLY', scope: '', team: { servicing: 'Kalyani', ...planned('Brinell'), design: 'Neha, Achal', video: 'Sanket' } },
  {
    name: 'CDS', code: 'CDS', scope: '8 posts each platform',
    team: { servicing: 'Sourabh', ...planned('Kalyani, Brinell'), design: 'Neha, Achal, Sanket, Devesh, Sourabh', video: 'Sourabh, Sanket', boost: BOOST },
    notes: {
      strategy: 'Instagram: Kalyani · LinkedIn: Brinell', content: 'Instagram: Kalyani · LinkedIn: Brinell',
      briefing: 'Instagram: Kalyani · LinkedIn: Brinell', captions: 'Instagram: Kalyani · LinkedIn: Brinell',
      design: 'Whoever is available', ...BOOST_NOTE,
    },
  },
];

const posts = (quantity: number, platform: DeliverableDto['platform'] = null): DeliverableDto => ({ name: 'Post', kind: 'post', platform, quantity });
const written = (name: string, quantity = 1, platform: DeliverableDto['platform'] = null): DeliverableDto => ({ name, kind: 'written', platform, quantity });

/** The "Quantum" column. One-time projects (OTPs) are not monthly, so they are left out. */
const DELIVERABLES: Record<string, DeliverableDto[]> = {
  INP: [posts(10), written('Article')],
  TT: [posts(22), written('Blog', 2)],
  TESHA: [posts(8), written('Email campaign'), written('Thought leadership', 2), written('DM outreach content')],
  RAT: [posts(16)],
  IJ: [posts(10)],
  ENT: [posts(10), written('Emailer', 2), written('Newsletter'), written('Ebook / case study')],
  RAP: [posts(10)],
  ZYL: [posts(8)],
  GRN: [posts(8)],
  COMP: [posts(8)],
  CDS: [posts(8, 'instagram'), posts(8, 'linkedin')],
};

if (env.NODE_ENV === 'production') throw new Error('The seed uses placeholder accounts and never runs in production.');
const db = new Db();
if (await db.team.count()) {
  console.log('WorkMesh already has data; nothing changed.');
} else {
  await db.$transaction(async (tx) => {
    const ids = new Map<string, string>();
    for (const name of new Set(TEAMS.flatMap(([, members]) => members))) {
      const founder = name.startsWith('Founder');
      const email = `${founder ? 'founder' : name.toLowerCase()}@workmesh.test`;
      ids.set(name, (await tx.person.create({ data: { name, email, role: founder ? 'founder' : 'employee' } })).id);
    }
    const idOf = (name: string) => {
      const id = ids.get(name);
      if (!id) throw new Error(`Unknown person ${name}`);
      return id;
    };
    for (const [position, [name, members]] of TEAMS.entries()) {
      await tx.team.create({
        data: { name, position, isFounders: position === 0, members: { create: members.map((m) => ({ personId: idOf(m) })) } },
      });
    }
    for (const [index, { team, notes = {}, ...client }] of CLIENTS.entries()) {
      await tx.client.create({
        data: {
          ...client,
          position: index + 1,
          assignments: {
            create: Object.entries(team).flatMap(([responsibility, names]) =>
              names.split(', ').map((n) => ({ responsibility: responsibility as Responsibility, personId: idOf(n) }))),
          },
          assignmentNotes: {
            create: Object.entries(notes).map(([responsibility, note]) => ({ responsibility: responsibility as Responsibility, note })),
          },
        },
      });
    }
  }, { timeout: 30_000 });
  console.log(`Loaded ${TEAMS.length} teams and ${CLIENTS.length} clients.`);
}
for (const [code, deliverables] of Object.entries(DELIVERABLES)) {
  const client = await db.client.findUnique({ where: { code }, include: { _count: { select: { deliverables: true } } } });
  if (!client || client._count.deliverables) continue;
  await db.deliverable.createMany({ data: deliverables.map((d, position) => ({ ...d, clientId: client.id, position })) });
  console.log(`Set monthly deliverables for ${client.name}`);
}
await db.$disconnect();
