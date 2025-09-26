import { Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';

export class RunAgentOptionsDto {
  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  stream?: boolean;

  @IsNumber()
  @IsOptional()
  @Type(() => Number)
  maxTurns?: number;

  @IsString()
  @IsOptional()
  @Type(() => String)
  previousResponseId?: string;

  @IsString()
  @IsOptional()
  @Type(() => String)
  conversationId?: string;

  @IsString()
  @IsOptional()
  @Type(() => String)
  sessionId?: string;
}

export class RunAgentDto {
  @IsString()
  @Type(() => String)
  input!: string;

  @ValidateNested()
  @Type(() => RunAgentOptionsDto)
  @IsOptional()
  options?: RunAgentOptionsDto;
}
