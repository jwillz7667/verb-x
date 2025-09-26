import { DashboardService } from '../../src/dashboard/dashboard.service';
import { TraceExportStatus } from '@prisma/client';

describe('DashboardService', () => {
  const agentCount = jest.fn();
  const traceCount = jest.fn();
  const traceFindMany = jest.fn();
  const traceUpdateMany = jest.fn();

  const prisma = {
    agent: { count: agentCount },
    trace: { count: traceCount, findMany: traceFindMany, updateMany: traceUpdateMany }
  } as unknown as Parameters<typeof DashboardService>[0];

  let service: DashboardService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new DashboardService(prisma);
  });

  it('computes stats and failure rate', async () => {
    agentCount.mockResolvedValue(3);
    traceCount.mockResolvedValueOnce(20).mockResolvedValueOnce(5).mockResolvedValueOnce(8);

    const result = await service.getStats('user-1');

    expect(result).toEqual({ agentCount: 3, runCount: 8, failureRate: 5 / 20 });
  });

  it('returns runs ordered by recent trace entries', async () => {
    traceFindMany.mockResolvedValue([
      {
        runId: 'run-1',
        logs: [
          {
            payload: {
              agentName: 'Sales Assistant'
            }
          }
        ],
        status: TraceExportStatus.COMPLETED,
        createdAt: new Date('2024-04-10T18:24:00.000Z')
      },
      {
        runId: 'run-2',
        logs: [],
        status: TraceExportStatus.FAILED,
        createdAt: new Date('2024-04-10T17:00:00.000Z')
      }
    ]);

    const runs = await service.getRuns('user-1');

    expect(runs).toEqual([
      {
        id: 'run-1',
        agent: 'Sales Assistant',
        status: 'success',
        startedAt: '2024-04-10T18:24:00.000Z'
      },
      {
        id: 'run-2',
        agent: 'Unknown',
        status: 'failed',
        startedAt: '2024-04-10T17:00:00.000Z'
      }
    ]);
  });

  it('marks runs acknowledged', async () => {
    traceUpdateMany.mockResolvedValue({ count: 1 });
    const result = await service.acknowledgeRun('user-1', 'run-1');
    expect(traceUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', runId: 'run-1' },
      data: { status: TraceExportStatus.COMPLETED }
    });
    expect(result).toEqual({ status: 'acknowledged' });
  });
});
