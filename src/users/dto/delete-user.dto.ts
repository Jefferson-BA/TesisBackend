import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DeleteUserDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  superadminPassword!: string;
}
