import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';
import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Get,
  UseGuards,
  Req,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AuthService } from '../services/auth.service';
import { SignupDto } from '../dto/signup.dto';
import { LoginDto } from '../dto/login.dto';
import { AcceptConsentDto } from '../dto/accept-consent.dto';
import { Roles } from '../decorators/roles.decorator';
import { RolesGuard } from '../guards/roles.guard';
import { AuthRateLimitGuard } from '../guards/auth-rate-limit.guard';
import { SessionsService } from '../services/sessions.service';
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionsService,
  ) {}

  @Post('logout')
  @UseGuards(AuthGuard('jwt'))
  @HttpCode(HttpStatus.OK)
  logout(@Req() req: AuthenticatedRequest) {
    return this.sessions.revokeToken(
      req.headers?.authorization?.replace(/^Bearer\s+/i, '') || '',
    );
  }

  @Post('signup')
  @UseGuards(AuthRateLimitGuard)
  @HttpCode(HttpStatus.CREATED)
  signup(@Body() signupDto: SignupDto) {
    return this.authService.signup(signupDto);
  }

  @Post('login')
  @UseGuards(AuthRateLimitGuard)
  @HttpCode(HttpStatus.OK)
  login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }
  @Get('profile')
  @UseGuards(AuthGuard('jwt'))
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.authService.getProfile(req.user.id);
  }

  @Post('consent')
  @UseGuards(AuthGuard('jwt'))
  @HttpCode(HttpStatus.OK)
  acceptConsent(
    @Req() req: AuthenticatedRequest,
    @Body() consent: AcceptConsentDto,
  ) {
    return this.authService.acceptConsent(req.user.id, consent);
  }
  @Get('admin-only')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  getAdminData() {
    return {
      message: '¡Bienvenido Jefe! Esta información es top secret.',
    };
  }
}
