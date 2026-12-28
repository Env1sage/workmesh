import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  canManagePeople, canManageTeams, canSeeDirectory, canSetRole, createPersonSchema, updatePersonSchema,
  type PersonDto, type TeamDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Db, record, type Tx } from '../common/db.js';
import { demand } from '../common/http.js';
import type { Person } from '../generated/prisma/client.js';

const toDto = ({ id, name, email, role, active }: Person): PersonDto => ({ id, name, email, role, active });

@Injectable()
export class PeopleService {
  constructor(private readonly db: Db) {}

  async list(viewer: Viewer) {
    demand(canSeeDirectory(viewer.role));
    return (await this.db.person.findMany({ where: { role: { not: 'client' } }, orderBy: { name: 'asc' } })).map(toDto);
  }

  async create(viewer: Viewer, input: z.output<typeof createPersonSchema>) {
    return this.db.$transaction((tx) => this.add(tx, viewer, input));
  }

  async add(tx: Tx, viewer: Viewer, input: z.output<typeof createPersonSchema>) {
    demand(canSetRole(viewer.role, null, input.role), 'Only a founder can give this role.');
    await this.assertEmailFree(tx, input.email);
    const person = await tx.person.create({ data: input });
    await this.syncFounderTeam(tx, person);
    await record(tx, 'person.added', viewer.id, { name: person.name, role: person.role });
    return toDto(person);
  }

  async update(viewer: Viewer, id: string, input: z.output<typeof updatePersonSchema>) {
    demand(canManagePeople(viewer.role));
    return this.db.$transaction(async (tx) => {
      const before = await tx.person.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Person not found.');
      demand(canSetRole(viewer.role, before.role, input.role ?? before.role), 'Only a founder can change this person.');
      if (input.email !== undefined && input.email !== before.email) await this.assertEmailFree(tx, input.email);
      const person = await tx.person.update({ where: { id }, data: input });
      await this.syncFounderTeam(tx, person);
      await this.assertFounderRemains(tx);
      if (!person.active || person.role !== before.role || person.email !== before.email) {
        await tx.session.deleteMany({ where: { personId: id } });
        await tx.signInLink.deleteMany({ where: { personId: id } });
      }
      await record(tx, 'person.changed', viewer.id, { name: person.name, changed: Object.keys(input) });
      return toDto(person);
    });
  }

  async teams(viewer: Viewer): Promise<TeamDto[]> {
    demand(canSeeDirectory(viewer.role));
    const teams = await this.db.team.findMany({
      orderBy: [{ isFounders: 'desc' }, { position: 'asc' }],
      include: { members: { include: { person: true }, orderBy: [{ isHead: 'desc' }, { person: { name: 'asc' } }] } },
    });
    return teams.map(({ id, name, isFounders, members }) => ({
      id, name, isFounders,
      members: members.map(({ isHead, person }) => ({
        id: person.id, name: person.name, role: person.role, active: person.active, isHead,
      })),
    }));
  }

  async createTeam(viewer: Viewer, name: string) {
    demand(canManageTeams(viewer.role));
    if (await this.db.team.findUnique({ where: { name } })) throw new ConflictException('A team with this name exists.');
    const position = (await this.db.team.count()) + 1;
    const { id } = await this.db.team.create({ data: { name, position } });
    await record(this.db, 'team.added', viewer.id, { team: name });
    return { id };
  }

  async setMember(viewer: Viewer, teamId: string, personId: string, isHead: boolean) {
    const { team, person } = await this.editableMembership(viewer, teamId, personId);
    if (isHead) {
      demand(viewer.role === 'founder', 'Only a founder can name a team head.');
      if (person.role !== 'head') throw new ConflictException(`Change ${person.name}'s role to Department head first.`);
    }
    await this.db.$transaction(async (tx) => {
      await tx.teamMember.upsert({
        where: { teamId_personId: { teamId, personId } },
        create: { teamId, personId, isHead },
        update: { isHead },
      });
      await record(tx, 'team.member_set', viewer.id, { team: team.name, name: person.name, isHead });
    });
  }

  async removeMember(viewer: Viewer, teamId: string, personId: string) {
    const { team, person } = await this.editableMembership(viewer, teamId, personId);
    await this.db.$transaction(async (tx) => {
      await tx.teamMember.deleteMany({ where: { teamId, personId } });
      await record(tx, 'team.member_removed', viewer.id, { team: team.name, name: person.name });
    });
  }

  private async editableMembership(viewer: Viewer, teamId: string, personId: string) {
    demand(canManageTeams(viewer.role));
    const [team, person] = await Promise.all([
      this.db.team.findUnique({ where: { id: teamId } }),
      this.db.person.findUnique({ where: { id: personId } }),
    ]);
    if (!team || !person) throw new NotFoundException('Team or person not found.');
    if (team.isFounders) throw new ConflictException('The Founders team follows the Founder role. Change the role instead.');
    return { team, person };
  }

  private async assertEmailFree(tx: Tx, email: string | null) {
    if (email && (await tx.person.findUnique({ where: { email } }))) {
      throw new ConflictException('Someone already uses this email.');
    }
  }

  private async syncFounderTeam(tx: Tx, person: Person) {
    const founders = await tx.team.findFirstOrThrow({ where: { isFounders: true } });
    const key = { teamId: founders.id, personId: person.id };
    if (person.role === 'founder') {
      await tx.teamMember.upsert({ where: { teamId_personId: key }, create: key, update: {} });
    } else {
      await tx.teamMember.deleteMany({ where: key });
    }
    if (person.role !== 'head') await tx.teamMember.updateMany({ where: { personId: person.id }, data: { isHead: false } });
  }

  private async assertFounderRemains(tx: Tx) {
    if (!(await tx.person.count({ where: { role: 'founder', active: true, email: { not: null } } }))) {
      throw new ConflictException('At least one active founder with an email must remain.');
    }
  }
}
