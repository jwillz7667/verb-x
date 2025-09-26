import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { TraceExportStatus, type Prisma } from '@prisma/client';

interface DashboardStats {
  agentCount: number;
  runCount: number;
  failureRate: number;
}

interface DashboardRun {
  id: string;
  agent: string;
  status: 'success' | 'failed';
  startedAt: string;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats(userId: string | undefined): Promise<DashboardStats> {
    if (!userId) {
      throw new UnauthorizedException('User context required');
    }

    const now = new Date();
    const lastDay = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [agentCount, totalRuns, failureRuns, lastDayRuns] = await Promise.all([
      this.prisma.agent.count({ where: { userId } }),
      this.prisma.trace.count({ where: { userId } }),
      this.prisma.trace.count({ where: { userId, status: TraceExportStatus.FAILED } }),
      this.prisma.trace.count({ where: { userId, createdAt: { gte: lastDay } } })
    ]);

    const failureRate = totalRuns > 0 ? failureRuns / totalRuns : 0;

    return {
      agentCount,
      runCount: lastDayRuns,
      failureRate
    };
  }

  async getRuns(userId: string | undefined): Promise<DashboardRun[]> {
    if (!userId) {
      throw new UnauthorizedException('User context required');
    }

    const traces = await this.prisma.trace.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20
    });

    return traces.map((trace) => ({
      id: trace.runId,
      agent: this.extractAgentName(trace.logs),
      status: trace.status === TraceExportStatus.FAILED ? 'failed' : 'success',
      startedAt: trace.createdAt.toISOString()
    }));
  }

  async acknowledgeRun(userId: string | undefined, runId: string): Promise<{ status: 'acknowledged' }> {
    if (!userId) {
      throw new UnauthorizedException('User context required');
    }

    await this.prisma.trace.updateMany({
      where: { userId, runId },
      data: { status: TraceExportStatus.COMPLETED }
    });

    return { status: 'acknowledged' };
  }

  private extractAgentName(logs: Prisma.JsonValue): string {
    if (!Array.isArray(logs)) {
      return 'Unknown';
    }

    for (const entry of logs) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }

      const payload = (entry as { payload?: unknown }).payload;
      if (!payload || typeof payload !== 'object') {
        continue;
      }

      const record = payload as Record<string, unknown>;
      if (typeof record.agentName === 'string' && record.agentName.trim().length > 0) {
        return record.agentName;
      }

      if (typeof record.agent === 'string' && record.agent.trim().length > 0) {
        return record.agent;
      }
    }

    return 'Unknown';
  }
}
