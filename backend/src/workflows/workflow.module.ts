import { Inject, Injectable, Module, OnModuleDestroy, Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { AgentsModule } from '../agents/agents.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import { WorkflowController } from './workflow.controller.js';
import { WorkflowPublicController } from './workflow.public.controller.js';
import { WorkflowService } from './workflow.service.js';
import { WorkflowCommandHandler } from './handlers/workflow-command.handler.js';
import { WorkflowQueryHandler } from './handlers/workflow-query.handler.js';
import { WORKFLOW_QUEUE, WORKFLOW_QUEUE_NAME } from './workflow.constants.js';
import { WorkflowProcessor } from './processors/workflow.processor.js';
import type { WorkflowJobData } from './workflow.types.js';

const handlers = [WorkflowCommandHandler, WorkflowQueryHandler];

const workflowQueueProvider: Provider = {
  provide: WORKFLOW_QUEUE,
  inject: [REDIS_CLIENT],
  useFactory: (redis: Redis) => {
    const connection = redis.duplicate();
    return new Queue<WorkflowJobData>(WORKFLOW_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000
        }
      }
    });
  }
};

@Injectable()
class WorkflowQueueLifecycle implements OnModuleDestroy {
  constructor(@Inject(WORKFLOW_QUEUE) private readonly queue: Queue<WorkflowJobData>) {}

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}

@Module({
  imports: [CqrsModule, AgentsModule, PrismaModule],
  controllers: [WorkflowController, WorkflowPublicController],
  providers: [
    WorkflowService,
    WorkflowProcessor,
    workflowQueueProvider,
    WorkflowQueueLifecycle,
    ...handlers
  ],
  exports: [WorkflowService]
})
export class WorkflowsModule {}
