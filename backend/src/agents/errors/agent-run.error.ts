import { HttpException, HttpStatus } from '@nestjs/common';

export class AgentRunError extends HttpException {
  constructor(message: string, traceId?: string, cause?: unknown) {
    super({ message, traceId }, HttpStatus.INTERNAL_SERVER_ERROR, { cause });
  }
}
