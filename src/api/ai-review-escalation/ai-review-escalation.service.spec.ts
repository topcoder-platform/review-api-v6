import { AiReviewEscalationService } from './ai-review-escalation.service';
import { PrismaService } from '../../shared/modules/global/prisma.service';
import { ResourcePrismaService } from '../../shared/modules/global/resource-prisma.service';
import { ChallengeApiService } from '../../shared/modules/global/challenge.service';
import { ChallengePrismaService } from '../../shared/modules/global/challenge-prisma.service';
import { EventBusService } from '../../shared/modules/global/eventBus.service';
import { MemberService } from '../../shared/modules/global/member.service';
import { JwtUser } from '../../shared/modules/global/jwt.service';

describe('AI Screening escalations', () => {
  const reviewer = { userId: '1', roles: ['User'] } as JwtUser;
  const approval = { approverNotes: 'Verified submission' };
  const request = { escalationNotes: 'Please check the AI result' };
  function setup(open: boolean) {
    const decision = {
      id: 'd',
      submissionId: 's',
      status: 'FAILED',
      config: { challengeId: 'c' },
    };
    const tx = {
      aiReviewDecisionEscalation: {
        create: jest
          .fn()
          .mockImplementation(({ data }) => Promise.resolve(data)),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      aiReviewDecision: {
        findUnique: jest.fn().mockResolvedValue(decision),
        update: jest.fn(),
      },
      submission: { updateMany: jest.fn() },
    };
    const resource = {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    };
    const phases = [
      { name: 'AI Screening', isOpen: open },
      { name: 'Review', isOpen: false, scheduledStartDate: new Date(0) },
    ];
    const query = jest.fn().mockResolvedValue(phases);
    const service = new AiReviewEscalationService(
      {
        ...tx,
        $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
      } as unknown as PrismaService,
      { resource } as unknown as ResourcePrismaService,
      {
        getChallengeDetail: jest.fn().mockResolvedValue({ phases }),
        isPhaseOpen: jest.fn().mockResolvedValue(false),
      } as unknown as ChallengeApiService,
      { $queryRaw: query } as unknown as ChallengePrismaService,
      {} as EventBusService,
      {} as MemberService,
    );
    return { service, tx, resource, query };
  }

  it.each([true, false])(
    'checks the actual AI Screening phase for a reviewer (open=%s)',
    async (open) => {
      const { service, tx, resource } = setup(open);
      resource.findFirst
        .mockResolvedValueOnce({ id: 'assigned' })
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'reviewer' });
      const result = service.create('d', request, reviewer);
      if (open) {
        await expect(result).resolves.toMatchObject({
          status: 'PENDING_APPROVAL',
        });
      } else {
        await expect(result).rejects.toThrow('only allowed');
        expect(tx.aiReviewDecisionEscalation.create).not.toHaveBeenCalled();
      }
    },
  );

  it('unlocks an AI failure without assigning reviews for a phase that has not opened', async () => {
    const { service, tx, resource, query } = setup(true);
    resource.findFirst.mockResolvedValue({ id: 'copilot' });
    await expect(
      service.create('d', approval, reviewer),
    ).resolves.toMatchObject({ status: 'APPROVED' });
    expect(query).toHaveBeenCalledTimes(1);
    expect(tx.submission.updateMany).toHaveBeenCalledWith({
      where: { id: 's', status: 'AI_FAILED_REVIEW' },
      data: { status: 'ACTIVE' },
    });
    expect(tx.aiReviewDecision.update).toHaveBeenCalledWith({
      where: { id: 'd' },
      data: expect.objectContaining({
        status: 'HUMAN_OVERRIDE',
        submissionLocked: false,
      }),
    });
  });
});
