import { BadRequestException } from '@nestjs/common';

export class GuardrailViolationError extends BadRequestException {
  constructor(message: string, public readonly guardrailName: string) {
    super({ message, guardrail: guardrailName });
  }
}
