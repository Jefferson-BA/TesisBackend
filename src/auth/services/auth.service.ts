import {
  Injectable,
  UnauthorizedException,
  InternalServerErrorException,
  BadRequestException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

import { UsersService } from '../../users/services/users.service';
import { RolesService } from '../../roles/services/roles.service';
import { RoleType } from '../../roles/enums/role-type.enum';

import { SignupDto } from '../dto/signup.dto';
import { LoginDto } from '../dto/login.dto';
import { AcceptConsentDto } from '../dto/accept-consent.dto';
import { randomUUID } from 'node:crypto';
import { User } from '../../users/entities/user.entity';
import { profileStatus } from '../../users/utils/profile-status';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly rolesService: RolesService,
    private readonly jwtService: JwtService,
  ) {}

  // ==========================
  // REGISTRO DE USUARIO
  // ==========================
  async signup(signupDto: SignupDto) {
    const role = await this.rolesService.findByName(RoleType.USER);

    if (!role) {
      throw new InternalServerErrorException(
        'Los roles no han sido inicializados en la base de datos',
      );
    }

    const acceptedAt = new Date();
    const newUser = await this.usersService.create({
      ...signupDto,
      roleId: role.id,
      termsAcceptedAt:
        signupDto.acceptedTerms === true ? acceptedAt : undefined,
      privacyAcceptedAt:
        signupDto.acceptedPrivacy === true ? acceptedAt : undefined,
    });

    return {
      message: 'Usuario registrado con éxito',
      user: newUser,
    };
  }

  async getProfile(userId: number) {
    const user = await this.usersService.findActiveById(userId);
    if (!user) throw new UnauthorizedException('La cuenta no está disponible');
    return {
      user: this.publicUser(user),
    };
  }

  async acceptConsent(userId: number, consent: AcceptConsentDto) {
    if (consent.acceptedTerms !== true || consent.acceptedPrivacy !== true)
      throw new BadRequestException('Se requiere aceptacion explicita');
    await this.usersService.acceptConsent(userId);
    return this.getProfile(userId);
  }

  // ==========================
  // INICIO DE SESIÓN
  // ==========================
  async login(loginDto: LoginDto) {
    const user = await this.usersService.findOneByEmail(loginDto.email);

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }

    const isPasswordValid = await user.comparePassword(loginDto.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }

    const userRoleName = user.role?.name || 'user';

    const payload = {
      jti: randomUUID(),
      sub: user.id,
      email: user.email,
      role: userRoleName,
    };

    return {
      access_token: this.jwtService.sign(payload),
      user: this.publicUser(user),
    };
  }

  private publicUser(user: User) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role?.name || 'user',
      phone: user.phone || '',
      address: user.address || '',
      ...profileStatus(user),
      acceptedTerms: user.termsAcceptedAt != null,
      acceptedPrivacy: user.privacyAcceptedAt != null,
      termsAcceptedAt: user.termsAcceptedAt?.toISOString() ?? null,
      privacyAcceptedAt: user.privacyAcceptedAt?.toISOString() ?? null,
    };
  }
}
