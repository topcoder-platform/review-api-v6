jest.mock('nanoid', () => ({
  __esModule: true,
  nanoid: () => 'mock-nanoid',
}));

import { UnauthorizedException } from '@nestjs/common';
import { MyReviewService } from './myReview.service';
import { ChallengeStatus } from '../../shared/enums/challengeStatus.enum';
import { UserRole } from '../../shared/enums/userRole.enum';

describe('MyReviewService', () => {
  let service: MyReviewService;
  const challengePrismaMock = {
    $queryRaw: jest.fn(),
  };
  const memberPrismaMock = {
    member: {
      findMany: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    memberPrismaMock.member.findMany.mockResolvedValue([]);
    service = new MyReviewService(
      challengePrismaMock as any,
      memberPrismaMock as any,
    );
  });

  it('returns mapped summaries for admin users', async () => {
    const now = new Date();
    const future = new Date(now.getTime() + 60_000);

    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: BigInt(1) }])
      .mockResolvedValueOnce([
        {
          challengeId: 'challenge-1',
          challengeName: 'Test Challenge',
          challengeTypeId: 'type-1',
          challengeTypeName: 'Development',
          currentPhaseName: 'Review',
          currentPhaseScheduledEnd: future,
          currentPhaseActualEnd: null,
          resourceRoleName: null,
          challengeEndDate: future,
          numOfSubmissions: 2,
          isIterativeReviewPhaseOpen: true,
          totalReviews: BigInt(4),
          completedReviews: BigInt(2),
          winners: null,
        },
      ]);

    const result = await service.getMyReviews({ isMachine: true }, {});

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      challengeId: 'challenge-1',
      challengeName: 'Test Challenge',
      challengeTypeId: 'type-1',
      challengeTypeName: 'Development',
      currentPhaseName: 'Review',
      resourceRoleName: 'Admin',
      reviewProgress: 0.5,
      numOfSubmissions: 2,
      isIterativeReviewPhaseOpen: true,
    });
    expect(result.data[0].timeLeftInCurrentPhase).toBeGreaterThan(0);
    expect(result.meta).toEqual({
      page: 1,
      perPage: 10,
      totalCount: 1,
      totalPages: 1,
    });
  });

  it('includes winners when available for past challenges', async () => {
    const pastDate = new Date(Date.now() - 86_400_000);

    memberPrismaMock.member.findMany.mockResolvedValueOnce([
      {
        userId: BigInt(12345),
        maxRating: {
          rating: 2760,
        },
      },
    ]);

    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        {
          challengeId: 'challenge-2',
          challengeName: 'Completed Challenge',
          challengeTypeId: null,
          challengeTypeName: null,
          currentPhaseName: null,
          currentPhaseScheduledEnd: null,
          currentPhaseActualEnd: null,
          resourceRoleName: 'Reviewer',
          challengeEndDate: pastDate,
          totalReviews: 1n,
          completedReviews: 1n,
          winners: [
            {
              userId: 12345,
              handle: 'topcoder',
              placement: 1,
              type: 'CHALLENGE_PRIZES',
            },
          ],
          status: 'COMPLETED',
        },
      ]);

    const result = await service.getMyReviews(
      { isMachine: false, userId: 'reviewer-1' },
      { past: 'true' },
    );

    expect(result.data).toHaveLength(1);
    expect(result.data[0].winners).toEqual([
      {
        userId: 12345,
        handle: 'topcoder',
        placement: 1,
        type: 'CHALLENGE_PRIZES',
        maxRating: 2760,
      },
    ]);
    expect(result.data[0].timeLeftInCurrentPhase).toBe(0);
    expect(result.data[0].resourceRoleName).toBe('Reviewer');
    expect(result.meta).toEqual({
      page: 1,
      perPage: 10,
      totalCount: 1,
      totalPages: 1,
    });
    expect(challengePrismaMock.$queryRaw).toHaveBeenCalledTimes(2);
    expect(memberPrismaMock.member.findMany).toHaveBeenCalledWith({
      where: {
        userId: {
          in: [BigInt(12345)],
        },
      },
      select: {
        userId: true,
        maxRating: {
          select: {
            rating: true,
          },
        },
      },
    });
  });

  it('throws when user context is missing', async () => {
    await expect(
      service.getMyReviews({ isMachine: false }, {}),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('short-circuits when no challenges are found', async () => {
    challengePrismaMock.$queryRaw.mockResolvedValueOnce([{ total: 0n }]);

    const result = await service.getMyReviews(
      { isMachine: true },
      { challengeTypeId: 'type-2' },
    );

    expect(result).toEqual({
      data: [],
      meta: {
        page: 1,
        perPage: 10,
        totalCount: 0,
        totalPages: 0,
      },
    });
  });

  it('queries past challenge statuses when past filter is true', async () => {
    const pastStatuses = [
      'COMPLETED',
      'CANCELLED',
      'CANCELLED_FAILED_REVIEW',
      'CANCELLED_FAILED_SCREENING',
      'CANCELLED_ZERO_SUBMISSIONS',
      'CANCELLED_CLIENT_REQUEST',
    ];

    challengePrismaMock.$queryRaw.mockResolvedValueOnce([{ total: 0n }]);

    const result = await service.getMyReviews(
      { isMachine: false, userId: '123' },
      { past: 'true' },
    );

    expect(result).toEqual({
      data: [],
      meta: {
        page: 1,
        perPage: 10,
        totalCount: 0,
        totalPages: 0,
      },
    });
    const query = challengePrismaMock.$queryRaw.mock.calls[0][0];
    const queryDetails = query.inspect();

    expect(queryDetails.sql).toContain('c.status IN');
    expect(queryDetails.values).toEqual(expect.arrayContaining(pastStatuses));
  });

  it('filters by specific challenge status when provided for past reviews', async () => {
    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([]);

    await service.getMyReviews(
      { isMachine: false, userId: '123' },
      { past: 'true', challengeStatus: ChallengeStatus.COMPLETED },
    );

    const query = challengePrismaMock.$queryRaw.mock.calls[0][0];
    const queryDetails = query.inspect();

    expect(queryDetails.sql).toMatch(/c\.status = \?::"ChallengeStatusEnum"/);
    expect(queryDetails.sql).not.toContain('c.status IN');
    expect(queryDetails.values).toContain(ChallengeStatus.COMPLETED);
  });

  it('pages role-filtered past reviews by distinct challenge before restoring resource rows', async () => {
    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([]);

    await service.getMyReviews(
      { isMachine: false, userId: '151743' },
      {
        past: 'true',
        resourceRoleIds:
          ' reviewer-role-id, ,screener-role-id,reviewer-role-id, ',
      },
      { page: 1, perPage: 50 },
    );

    const [countQuery, rowQuery] = challengePrismaMock.$queryRaw.mock.calls.map(
      (call) => call[0] as { inspect(): { sql: string; values: unknown[] } },
    );

    [countQuery, rowQuery].forEach((query) => {
      const queryDetails = query.inspect();
      const sql = queryDetails.sql.replace(/\s+/g, ' ');
      const requestedRoleValues = queryDetails.values.filter(
        (value) => value === 'reviewer-role-id' || value === 'screener-role-id',
      );

      expect(sql).toContain('r."roleId" IN (?, ?)');
      expect(requestedRoleValues).toEqual([
        'reviewer-role-id',
        'screener-role-id',
      ]);
      expect(queryDetails.values).not.toContain('');
    });

    const countSql = countQuery.inspect().sql.replace(/\s+/g, ' ');
    const rowSql = rowQuery.inspect().sql.replace(/\s+/g, ' ');
    const limitPosition = rowSql.indexOf('LIMIT ?');
    const finalResourceJoinPosition = rowSql.indexOf('JOIN base_matches bm');

    expect(countSql).toContain('SELECT COUNT(DISTINCT c.id) AS "total"');
    expect(rowSql).toContain('challenge_page AS MATERIALIZED');
    expect(rowSql).toContain('SELECT DISTINCT "challengeId"');
    expect(limitPosition).toBeGreaterThan(-1);
    expect(finalResourceJoinPosition).toBeGreaterThan(limitPosition);
  });

  it('filters member-ordered past reviews by the requested resource roles', async () => {
    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([]);

    await service.getMyReviews(
      { isMachine: false, userId: '151743' },
      {
        past: 'true',
        resourceRoleIds: 'reviewer-role-id,screener-role-id',
        sortBy: 'challengeName',
      },
      { page: 1, perPage: 50 },
    );

    const rowQuery = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const queryDetails = rowQuery.inspect();
    const sql = queryDetails.sql.replace(/\s+/g, ' ');

    expect(sql).toContain('base_matches AS MATERIALIZED');
    expect(sql).toContain('challenge_page AS MATERIALIZED');
    expect(sql.indexOf('LIMIT ?')).toBeLessThan(
      sql.indexOf('JOIN base_matches bm'),
    );
    expect(sql).toContain('r."roleId" IN (?, ?)');
    expect(queryDetails.values).toEqual(
      expect.arrayContaining(['reviewer-role-id', 'screener-role-id']),
    );
  });

  it('joins member resources in the admin count query when filtering by role', async () => {
    challengePrismaMock.$queryRaw.mockResolvedValueOnce([{ total: 0n }]);

    await service.getMyReviews(
      { isMachine: true, userId: 'admin-member-id' },
      { resourceRoleIds: 'reviewer-role-id' },
    );

    const countQuery = challengePrismaMock.$queryRaw.mock.calls[0][0];
    const queryDetails = countQuery.inspect();
    const sql = queryDetails.sql.replace(/\s+/g, ' ');

    expect(sql).toContain('LEFT JOIN resources."Resource" r');
    expect(sql).toContain('r."memberId" = ?');
    expect(sql).toContain('r."roleId" IN (?)');
    expect(queryDetails.values).toEqual(
      expect.arrayContaining(['admin-member-id', 'reviewer-role-id']),
    );
  });

  it('binds the admin member ID through the resource column on the active challenges page', async () => {
    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([]);

    await service.getMyReviews(
      { isMachine: false, roles: [UserRole.Admin], userId: '123' },
      { sortBy: 'phaseEndDate', sortOrder: 'asc' },
      { page: 1, perPage: 50 },
    );

    const rowQuery = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const { sql, values } = rowQuery.inspect();
    expect(sql).toContain('r."memberId" = ?');
    expect(sql).not.toMatch(/\?\s+IS\s+NOT\s+NULL/i);
    expect(values).toContain('123');
  });

  it('uses challenge-level pagination for an admin past-role filter', async () => {
    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([]);

    await service.getMyReviews(
      { isMachine: true, userId: 'admin-member-id' },
      { past: 'true', resourceRoleIds: 'reviewer-role-id' },
      { page: 1, perPage: 50 },
    );

    const [countQuery, rowQuery] = challengePrismaMock.$queryRaw.mock.calls.map(
      (call) => call[0] as { inspect(): { sql: string; values: unknown[] } },
    );
    const countSql = countQuery.inspect().sql.replace(/\s+/g, ' ');
    const rowSql = rowQuery.inspect().sql.replace(/\s+/g, ' ');

    expect(countSql).toContain('SELECT COUNT(DISTINCT c.id) AS "total"');
    expect(rowSql).toContain('challenge_page AS MATERIALIZED');
    expect(rowSql.indexOf('LIMIT ?')).toBeLessThan(
      rowSql.indexOf('JOIN base_matches bm'),
    );
  });

  it('uses a paged base query for past member challenge end sorting', async () => {
    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([]);

    await service.getMyReviews(
      { isMachine: false, userId: '151743' },
      { past: 'true', sortBy: 'challengeEndDate', sortOrder: 'desc' },
      { page: 1, perPage: 50 },
    );

    const query = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const queryDetails = query.inspect();
    const sql = queryDetails.sql.replace(/\s+/g, ' ');
    const countSql = challengePrismaMock.$queryRaw.mock.calls[0][0]
      .inspect()
      .sql.replace(/\s+/g, ' ');

    expect(countSql).toContain('SELECT COUNT(*) AS "total"');
    expect(sql).toContain('base_page AS MATERIALIZED');
    expect(sql).toContain('JOIN LATERAL');
    expect(sql).not.toContain('challenge_page AS MATERIALIZED');
    expect(sql).not.toContain('COUNT(*) OVER() AS "totalCount"');
    expect(sql).toContain('ORDER BY c."endDate" DESC NULLS LAST');
    expect(sql).toContain('ORDER BY bp."challengeEndDate" DESC NULLS LAST');
    expect(queryDetails.values).toEqual(expect.arrayContaining(['151743']));
    expect(queryDetails.values).toEqual(expect.arrayContaining([50, 0]));
    expect(challengePrismaMock.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('reports negative time left when a phase is overdue and uses signed ordering', async () => {
    const now = Date.now();
    const past = new Date(now - 10_000);

    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        {
          challengeId: 'challenge-3',
          challengeName: 'Overdue Challenge',
          challengeTypeId: 'type-2',
          challengeTypeName: 'QA',
          currentPhaseName: 'Review',
          currentPhaseScheduledEnd: null,
          currentPhaseActualEnd: past,
          resourceRoleName: null,
          challengeEndDate: new Date(now + 86_400_000),
          totalReviews: BigInt(2),
          completedReviews: BigInt(1),
          winners: null,
        },
      ]);

    const result = await service.getMyReviews(
      { isMachine: true },
      { sortBy: 'timeLeft' },
    );

    expect(result.data).toHaveLength(1);
    expect(result.data[0].timeLeftInCurrentPhase).toBeLessThan(0);

    const rowQuery = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const normalizedSql = rowQuery.inspect().sql.replace(/\s+/g, ' ');

    expect(normalizedSql).toContain('EXTRACT(EPOCH FROM ( COALESCE');
    expect(normalizedSql).not.toContain('GREATEST');
  });

  it('applies requested sorting for active challenges', async () => {
    const future = new Date(Date.now() + 60_000);

    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        {
          challengeId: 'challenge-1',
          challengeName: 'Alpha',
          challengeTypeId: null,
          challengeTypeName: null,
          currentPhaseName: 'Review',
          currentPhaseScheduledEnd: future,
          currentPhaseActualEnd: null,
          resourceRoleName: null,
          challengeEndDate: future,
          totalReviews: 0n,
          completedReviews: 0n,
          winners: null,
        },
      ]);

    await service.getMyReviews(
      { isMachine: true },
      { sortBy: 'challengeName', sortOrder: 'desc' },
    );

    const query = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const sql = query.inspect().sql.replace(/\s+/g, ' ');
    expect(sql).toContain('ORDER BY');
    expect(sql).toContain('c.name DESC NULLS LAST');
    expect(sql).toContain('c."createdAt" DESC NULLS LAST');
  });

  it('returns submission and iterative review phase state for active challenges', async () => {
    const future = new Date(Date.now() + 60_000);

    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        {
          challengeId: 'challenge-topgear',
          challengeName: 'Topgear Task Challenge',
          challengeTypeId: 'type-topgear',
          challengeTypeName: 'Topgear Task',
          currentPhaseName: 'Topgear Submission',
          currentPhaseScheduledEnd: future,
          currentPhaseActualEnd: null,
          resourceRoleName: 'Reviewer',
          challengeEndDate: future,
          numOfSubmissions: 3,
          isIterativeReviewPhaseOpen: false,
          totalReviews: 0n,
          completedReviews: 0n,
          winners: null,
          status: 'ACTIVE',
        },
      ]);

    const result = await service.getMyReviews(
      { isMachine: false, userId: '151743' },
      {},
    );

    expect(result.data[0]).toMatchObject({
      challengeId: 'challenge-topgear',
      numOfSubmissions: 3,
      isIterativeReviewPhaseOpen: false,
    });

    const rowQuery = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const sql = rowQuery.inspect().sql.replace(/\s+/g, ' ');

    expect(sql).toContain('c."numOfSubmissions" AS "numOfSubmissions"');
    expect(sql).toContain(
      'iterative_review_phase."isIterativeReviewPhaseOpen" AS "isIterativeReviewPhaseOpen"',
    );
    expect(sql).toContain("LOWER(p.name) = 'iterative review'");
  });

  it('enables time left and challenge end sorting options', async () => {
    const future = new Date(Date.now() + 120_000);

    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        {
          challengeId: 'challenge-2',
          challengeName: 'Beta',
          challengeTypeId: null,
          challengeTypeName: null,
          currentPhaseName: 'Review',
          currentPhaseScheduledEnd: future,
          currentPhaseActualEnd: null,
          resourceRoleName: null,
          challengeEndDate: future,
          totalReviews: 0n,
          completedReviews: 0n,
          winners: null,
        },
      ]);

    await service.getMyReviews(
      { isMachine: true },
      {
        past: 'true',
        sortBy: 'challengeEndDate',
        sortOrder: 'asc',
      },
    );

    const rowQueryCall = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const sql = rowQueryCall.inspect().sql.replace(/\s+/g, ' ');
    expect(sql).toContain('c."endDate" ASC NULLS LAST');

    challengePrismaMock.$queryRaw.mockClear();
    challengePrismaMock.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        {
          challengeId: 'challenge-3',
          challengeName: 'Gamma',
          challengeTypeId: null,
          challengeTypeName: null,
          currentPhaseName: 'Review',
          currentPhaseScheduledEnd: future,
          currentPhaseActualEnd: null,
          resourceRoleName: null,
          challengeEndDate: future,
          totalReviews: 0n,
          completedReviews: 0n,
          winners: null,
        },
      ]);

    await service.getMyReviews(
      { isMachine: true },
      { sortBy: 'timeLeft', sortOrder: 'asc' },
    );

    const activeQuery = challengePrismaMock.$queryRaw.mock.calls[1][0];
    const activeSql = activeQuery.inspect().sql.replace(/\s+/g, ' ');
    expect(activeSql).toMatch(
      /EXTRACT\(EPOCH FROM \( COALESCE\(cp\."actualEndDate", cp\."scheduledEndDate"\) - NOW\(\)\)\) ASC NULLS LAST/,
    );
  });
});
