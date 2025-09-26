import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested
} from 'class-validator';

export class AgentToolDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsObject()
  @IsOptional()
  parameters?: Record<string, unknown>;

  @IsIn(['never', 'always', 'manual'])
  @IsOptional()
  requireApproval?: 'never' | 'always' | 'manual';

  @IsString()
  @IsNotEmpty()
  executeCode!: string;
}

export class AgentHandoffDto {
  @IsString()
  @IsNotEmpty()
  to!: string;

  @IsString()
  @IsOptional()
  conditionCode?: string;
}

export class AgentGuardrailDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsIn(['input', 'output'])
  type!: 'input' | 'output';

  @IsString()
  @IsNotEmpty()
  validateCode!: string;
}

export class CreateAgentDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  instructions!: string;

  @IsString()
  @IsOptional()
  model?: string;

  @ValidateNested({ each: true })
  @Type(() => AgentToolDto)
  @IsArray()
  @IsOptional()
  tools?: AgentToolDto[];

  @ValidateNested({ each: true })
  @Type(() => AgentHandoffDto)
  @IsArray()
  @IsOptional()
  handoffs?: AgentHandoffDto[];

  @ValidateNested({ each: true })
  @Type(() => AgentGuardrailDto)
  @IsArray()
  @IsOptional()
  guardrails?: AgentGuardrailDto[];

  @IsObject()
  @IsOptional()
  outputType?: Record<string, unknown>;
}
