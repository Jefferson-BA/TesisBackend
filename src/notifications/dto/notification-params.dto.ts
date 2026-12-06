import { IsUUID } from 'class-validator';

export class NotificationParamsDto {
  @IsUUID('4')
  id!: string;
}
