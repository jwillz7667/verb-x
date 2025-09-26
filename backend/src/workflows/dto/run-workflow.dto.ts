import { Type } from 'class-transformer';
import { IsOptional, IsString } from 'class-validator';

export class RunWorkflowDto {
  @IsString()
  @Type(() => String)
  workflowId!: string;

  @IsString()
  @Type(() => String)
  input!: string;

  @IsString()
  @IsOptional()
  @Type(() => String)
  sessionId?: string;
}
