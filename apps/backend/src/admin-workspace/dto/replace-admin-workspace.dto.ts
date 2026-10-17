import { IsObject } from 'class-validator';

export class ReplaceAdminWorkspaceDto {
  @IsObject()
  data!: Record<string, unknown>;
}
