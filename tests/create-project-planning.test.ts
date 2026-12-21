import { describe, expect, it } from 'vitest';
import { listCyclesDomain, listMilestonesDomain } from '../convex/domain/planning';
import { createProjectDomain } from '../convex/domain/projects';
import { isAppError } from '../convex/lib/errors';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Project creation with user-defined initial cycle & milestones', () => {
  it('atomically creates Cycle 1 (active) and user-defined milestones during project creation', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();

      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      const project = await createProjectDomain(ctx, ownerCtx, {
        name: 'Mobile App Redesign',
        description: 'v2 mobile client',
        visibility: 'private',
        startDate: '2026-12-21',
        targetDate: '2027-02-15',
        initialCycle: {
          name: 'Sprint 1',
          goal: 'Ship navigation shell and auth',
          startDate: '2026-12-21',
          endDate: '2027-01-03',
        },
        initialMilestones: [
          { name: 'Alpha', targetDate: '2027-01-15' },
          { name: 'Beta Launch', targetDate: '2027-02-10' },
        ],
      });

      expect(project.initialCycleId).not.toBeNull();
      expect(project.milestonesCount).toBe(2);

      const cycles = await listCyclesDomain(ctx, ownerCtx, { projectId: project.id });
      expect(cycles).toHaveLength(1);
      expect(cycles[0]!.number).toBe(1);
      expect(cycles[0]!.name).toBe('Sprint 1');
      expect(cycles[0]!.goal).toBe('Ship navigation shell and auth');
      expect(cycles[0]!.status).toBe('active');
      expect(cycles[0]!.startDate).toBe('2026-12-21');
      expect(cycles[0]!.endDate).toBe('2027-01-03');

      const milestones = await listMilestonesDomain(ctx, ownerCtx, { projectId: project.id });
      expect(milestones).toHaveLength(2);
      expect(milestones.map((m) => ({ name: m.name, targetDate: m.targetDate }))).toEqual([
        { name: 'Alpha', targetDate: '2027-01-15' },
        { name: 'Beta Launch', targetDate: '2027-02-10' },
      ]);
    });
  });

  it('creates a clean project with zero cycles or milestones when omitted', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();

      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      const project = await createProjectDomain(ctx, ownerCtx, {
        name: 'Quick Scratchpad',
        visibility: 'workspace',
      });

      expect(project.initialCycleId).toBeNull();
      expect(project.milestonesCount).toBe(0);

      const cycles = await listCyclesDomain(ctx, ownerCtx, { projectId: project.id });
      const milestones = await listMilestonesDomain(ctx, ownerCtx, { projectId: project.id });
      expect(cycles).toHaveLength(0);
      expect(milestones).toHaveLength(0);
    });
  });

  it('rejects invalid cycle date ranges and invalid project target dates', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();

      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      let cycleErr: unknown = null;
      try {
        await createProjectDomain(ctx, ownerCtx, {
          name: 'Bad Cycle Project',
          initialCycle: {
            startDate: '2026-12-25',
            endDate: '2026-12-20',
          },
        });
      } catch (err) {
        cycleErr = err;
      }
      expect(isAppError(cycleErr, 'VALIDATION_ERROR')).toBe(true);

      let dateErr: unknown = null;
      try {
        await createProjectDomain(ctx, ownerCtx, {
          name: 'Bad Schedule Project',
          startDate: '2027-02-01',
          targetDate: '2027-01-01',
        });
      } catch (err) {
        dateErr = err;
      }
      expect(isAppError(dateErr, 'VALIDATION_ERROR')).toBe(true);
    });
  });
});
