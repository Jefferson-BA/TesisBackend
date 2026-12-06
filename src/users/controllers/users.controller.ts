import { UpdateProfileDto } from '../dto/update-profile.dto';
import { instanceToPlain } from 'class-transformer';
import { profileStatus } from '../utils/profile-status';
import type { AuthenticatedRequest } from '../../auth/interfaces/authenticated-request.interface';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  ParseIntPipe,
  Delete,
  UseInterceptors,
  ClassSerializerInterceptor,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { UsersService } from '../services/users.service';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateUserDto } from '../dto/update-user.dto';
import { PaginationDto } from '../../common/dtos/pagination.dto';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AuthGuard } from '@nestjs/passport';
import { DeleteUserDto } from '../dto/delete-user.dto';
import { SensitiveActionRateLimitGuard } from '../../auth/guards/sensitive-action-rate-limit.guard';

@Controller('users')
@UseInterceptors(ClassSerializerInterceptor)
@UseGuards(AuthGuard('jwt'), RolesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Patch('profile')
  async updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body() updateUserDto: UpdateProfileDto,
  ) {
    // Tu JwtStrategy inyecta los datos decodificados en req.user
    const userId = req.user.id;
    const user = await this.usersService.update(userId, updateUserDto);
    return { ...instanceToPlain(user), ...profileStatus(user) };
  }

  @Post()
  @Roles('SUPERADMIN')
  create(@Body() createUserDto: CreateUserDto) {
    return this.usersService.create(createUserDto);
  }

  @Get()
  @Roles('ADMIN', 'SUPERADMIN')
  findAll(@Query() paginationDto: PaginationDto) {
    return this.usersService.findAll(paginationDto);
  }

  @Get(':id')
  @Roles('ADMIN', 'SUPERADMIN')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  @Roles('SUPERADMIN')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    return this.usersService.update(id, updateUserDto);
  }

  @Delete(':id')
  @Roles('SUPERADMIN')
  @UseGuards(SensitiveActionRateLimitGuard)
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DeleteUserDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.remove(id, req.user.id, dto.superadminPassword);
  }
}
