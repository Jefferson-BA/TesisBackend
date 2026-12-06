import {
  Body,
  Controller,
  Get,
  Patch,
  Query,
  Req,
  Param,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { AuthenticatedRequest } from '../../auth/interfaces/authenticated-request.interface';
import { NotificationsService } from '../services/notifications.service';
import { ListNotificationsDto } from '../dto/list-notifications.dto';
import { NotificationParamsDto } from '../dto/notification-params.dto';
import {
  ReadNotificationDto,
  EmptyNotificationsQueryDto,
} from '../dto/read-notification.dto';

@Controller('notifications')
@UseGuards(AuthGuard('jwt'))
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest, @Query() query: ListNotificationsDto) {
    return this.notifications.list(req.user.id, query);
  }

  @Get('unread-count')
  unreadCount(
    @Req() req: AuthenticatedRequest,
    @Query() _query: EmptyNotificationsQueryDto,
  ) {
    void _query;
    return this.notifications.unreadCount(req.user.id);
  }

  @Patch('read-all')
  markAllRead(
    @Req() req: AuthenticatedRequest,
    @Body() _body: ReadNotificationDto,
    @Query() _query: EmptyNotificationsQueryDto,
  ) {
    void _body;
    void _query;
    return this.notifications.markAllRead(req.user.id);
  }

  @Patch(':id/read')
  markRead(
    @Req() req: AuthenticatedRequest,
    @Param() params: NotificationParamsDto,
    @Body() _body: ReadNotificationDto,
    @Query() _query: EmptyNotificationsQueryDto,
  ) {
    void _body;
    void _query;
    return this.notifications.markRead(req.user.id, params.id);
  }
}
