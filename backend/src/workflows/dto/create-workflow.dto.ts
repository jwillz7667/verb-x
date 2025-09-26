import { Type } from 'class-transformer';
import { IsNotEmptyObject, ValidateNested } from 'class-validator';
import type { IWorkflowGraph } from '@project/shared/types';

export class CreateWorkflowDto {
  @ValidateNested()
  @IsNotEmptyObject()
  @Type(() => Object)
  graph!: IWorkflowGraph;
}
