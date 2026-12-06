import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  OnModuleInit,
  Logger,
  ServiceUnavailableException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';

import { SystemConfig, ConfigCategory } from '../entities/system-config.entity';
import { User } from '../../users/entities/user.entity';
import { SuperadminAuditService } from '../audit/superadmin-audit.service';
import { AuditAction } from '../entities/audit-log.entity';
import { ClientInfo } from '../common/utils/client-info.util';

import { UpdateSystemConfigDto } from './dto/update-system-config.dto';
import { ToggleMaintenanceDto } from './dto/toggle-maintenance.dto';
import { UpdateChatbotConfigDto } from './dto/update-chatbot-config.dto';
import {
  CHATBOT_CONFIG_DEFAULTS,
  CHATBOT_CONFIG_KEYS,
  LEGACY_CHATBOT_KEYS,
  chatbotConfigured,
  parseChatbotSettings,
  publicAdminChatbotSettings,
} from '../../chatbot/config/chatbot-settings';

@Injectable()
export class SuperadminConfigService implements OnModuleInit {
  private readonly logger = new Logger(SuperadminConfigService.name);

  constructor(
    @InjectRepository(SystemConfig)
    private readonly configRepository: Repository<SystemConfig>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly auditService: SuperadminAuditService,
    @Optional() private readonly environment?: ConfigService,
  ) {}

  /**
   * 🚀 INICIALIZACIÓN DE PARÁMETROS BASE
   * Se cargan automáticamente los parámetros críticos si la tabla está vacía
   */
  async onModuleInit() {
    try {
      const count = await this.configRepository.count();
      if (count === 0) {
        this.logger.log(
          'Inicializando configuraciones globales del sistema...',
        );
        const initialConfigs: Partial<SystemConfig>[] = [
          {
            key: 'MAINTENANCE_MODE',
            value: 'false',
            category: ConfigCategory.GENERAL,
            description:
              'Activa o desactiva el modo mantenimiento global de la plataforma',
            isSecret: false,
          },
          {
            key: 'MAINTENANCE_MESSAGE',
            value:
              'El sistema se encuentra en mantenimiento programado. Volveremos pronto.',
            category: ConfigCategory.GENERAL,
            description:
              'Mensaje visible para comensales durante el modo mantenimiento',
            isSecret: false,
          },
          {
            key: 'TAX_RATE',
            value: '0.18',
            category: ConfigCategory.FINANCIAL,
            description:
              'Tasa de impuesto IGV aplicado en facturación (ej. 0.18 = 18%)',
            isSecret: false,
          },
          {
            key: 'DELIVERY_FEE',
            value: '5.00',
            category: ConfigCategory.FINANCIAL,
            description:
              'Costo fijo base por servicio de delivery en Soles (PEN)',
            isSecret: false,
          },
          {
            key: 'MIN_ORDER_AMOUNT',
            value: '10.00',
            category: ConfigCategory.FINANCIAL,
            description:
              'Monto mínimo en Soles (PEN) requerido para emitir un pedido',
            isSecret: false,
          },
          {
            key: 'SUPPORT_PHONE',
            value: process.env.SUPPORT_PHONE || '',
            category: ConfigCategory.GENERAL,
            description:
              'Teléfono o WhatsApp de atención al cliente de la sede principal',
            isSecret: false,
          },
          {
            key: 'CULQI_SECRET_KEY',
            value: process.env.CULQI_SECRET_KEY || '',
            category: ConfigCategory.INTEGRATIONS,
            description:
              'Llave privada / Secret Key de la pasarela de pagos Culqi',
            isSecret: true,
          },
        ];

        for (const conf of initialConfigs) {
          const entity = this.configRepository.create(conf);
          await this.configRepository.save(entity);
        }
        this.logger.log('Configuraciones globales inicializadas con éxito.');
      }
      // Add missing template keys even when other configuration already exists.
      // Ignore conflicts: startup must never replace an owner's configuration.
      await this.configRepository
        .createQueryBuilder()
        .insert()
        .into(SystemConfig)
        .values(
          Object.entries(CHATBOT_CONFIG_DEFAULTS).map(([key, value]) => ({
            key,
            value,
            category: ConfigCategory.INTEGRATIONS,
            description: 'Configuracion de la plantilla del asistente IA',
            isSecret: key === 'CHATBOT_API_KEY',
          })),
        )
        .orIgnore()
        .execute();
    } catch (error: unknown) {
      this.logger.warn(
        `No se pudo inicializar las configuraciones base: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * 🎭 ENMASCARAMIENTO DE CREDENCIALES SENSIBLES
   * Enmascara credenciales para respuestas administrativas.
   */
  private maskSensitiveValue(value: string): string {
    if (!value) return '';
    if (value.length <= 8) {
      return '••••••••';
    }
    const start = value.slice(0, 4);
    const end = value.slice(-4);
    return `${start}••••••••${end}`;
  }

  /**
   * 🔐 CONFIRMACIÓN DE CONTRASEÑA DE SUPERADMIN
   */
  private async verifySuperadminPassword(
    superadminId: number,
    providedPassword?: string,
  ): Promise<User> {
    if (!providedPassword) {
      throw new ForbiddenException(
        'Debes ingresar tu contraseña de superadmin para modificar credenciales o configuraciones críticas.',
      );
    }

    const superadmin = await this.userRepository.findOne({
      where: { id: superadminId },
    });

    if (!superadmin) {
      throw new NotFoundException('Superadmin autenticado no encontrado.');
    }

    const isValid = await bcrypt.compare(providedPassword, superadmin.password);
    if (!isValid) {
      throw new ForbiddenException(
        'Contraseña de superadmin incorrecta. Operación de configuración rechazada.',
      );
    }

    return superadmin;
  }

  /**
   * 📋 LISTAR TODAS LAS CONFIGURACIONES (Con llaves secretas enmascaradas)
   */
  async findAll() {
    const configs = await this.configRepository.find({
      order: { category: 'ASC', key: 'ASC' },
    });

    return configs
      .filter(
        (c) =>
          ![...CHATBOT_CONFIG_KEYS, ...LEGACY_CHATBOT_KEYS].includes(c.key),
      )
      .map((c) => ({
        id: c.id,
        key: c.key,
        value: c.isSecret ? this.maskSensitiveValue(c.value) : c.value,
        category: c.category,
        description: c.description,
        isSecret: c.isSecret,
        updatedByName: c.updatedByName,
        updatedAt: c.updatedAt,
      }));
  }

  /**
   * 🔍 CONSULTAR CONFIGURACIÓN ESPECÍFICA
   */
  async findOne(key: string) {
    this.requireGenericConfigKey(key);
    const config = await this.configRepository.findOne({
      where: { key: key.toUpperCase() },
    });

    if (!config) {
      throw new NotFoundException(
        `Parámetro de configuración '${key}' no encontrado.`,
      );
    }

    return {
      id: config.id,
      key: config.key,
      value: config.isSecret
        ? this.maskSensitiveValue(config.value)
        : config.value,
      category: config.category,
      description: config.description,
      isSecret: config.isSecret,
      updatedByName: config.updatedByName,
      updatedAt: config.updatedAt,
    };
  }

  /**
   * ✏️ ACTUALIZAR CONFIGURACIÓN O CREDENCIAL
   */
  async update(
    key: string,
    superadminId: number,
    dto: UpdateSystemConfigDto,
    clientInfo: ClientInfo,
  ) {
    this.requireGenericConfigKey(key);
    const upperKey = key.toUpperCase();
    const config = await this.configRepository.findOne({
      where: { key: upperKey },
    });

    if (!config) {
      throw new NotFoundException(
        `Parámetro de configuración '${key}' no encontrado.`,
      );
    }

    // All configuration changes affect the system and require fresh confirmation.
    const superadmin = await this.verifySuperadminPassword(
      superadminId,
      dto.superadminPassword,
    );

    const previousValue = config.isSecret
      ? this.maskSensitiveValue(config.value)
      : config.value;
    if (['TAX_RATE', 'DELIVERY_FEE', 'MIN_ORDER_AMOUNT'].includes(upperKey)) {
      const number = Number(dto.value);
      if (
        !dto.value.trim() ||
        !Number.isFinite(number) ||
        number < 0 ||
        (upperKey === 'TAX_RATE' && number > 1)
      )
        throw new BadRequestException('Valor financiero invalido');
    }
    if (
      upperKey === 'MAINTENANCE_MODE' &&
      !['true', 'false'].includes(dto.value)
    )
      throw new BadRequestException('Usa true o false');
    config.value = dto.value;
    if (dto.description) config.description = dto.description;
    config.updatedById = superadminId;
    config.updatedByName = superadmin?.name || 'Superadmin';

    const saved = await this.configRepository.save(config);

    // Auditoría
    await this.auditService.logAction({
      action: AuditAction.SYSTEM_CONFIG_UPDATED,
      entity: 'SystemConfig',
      entityId: config.key,
      performedBy: superadmin || { id: superadminId },
      ipAddress: clientInfo.ip,
      userAgent: clientInfo.userAgent,
      details: {
        key: config.key,
        previousValue: previousValue,
        newValue: config.isSecret
          ? this.maskSensitiveValue(dto.value)
          : dto.value,
        isSecret: config.isSecret,
      },
    });

    return {
      success: true,
      message: `Configuración '${config.key}' actualizada exitosamente.`,
      config: {
        id: saved.id,
        key: saved.key,
        value: saved.isSecret
          ? this.maskSensitiveValue(saved.value)
          : saved.value,
        category: saved.category,
        description: saved.description,
        isSecret: saved.isSecret,
        updatedAt: saved.updatedAt,
      },
    };
  }

  private requireGenericConfigKey(key: string) {
    if (
      [...CHATBOT_CONFIG_KEYS, ...LEGACY_CHATBOT_KEYS].includes(
        key.toUpperCase(),
      )
    )
      throw new BadRequestException(
        'Gestiona el asistente desde /superadmin/config/chatbot',
      );
  }

  async getChatbotConfig() {
    const rows = await this.configRepository.findBy({
      key: In(CHATBOT_CONFIG_KEYS),
    });
    return publicAdminChatbotSettings(
      parseChatbotSettings(
        Object.fromEntries(rows.map((row) => [row.key, row.value])),
      ),
    );
  }

  async getChatbotDiagnostics() {
    const config = await this.getChatbotConfig();
    const secret = this.environment?.get<string>('CHATBOT_PROXY_SECRET') ?? '';
    const issues: string[] = [];
    if (!config.enabled) issues.push('AI_DISABLED');
    if (!config.hasApiKey) issues.push('AI_KEY_MISSING');
    if (!config.model) issues.push('AI_MODEL_MISSING');
    if (!config.configured) issues.push('AI_NOT_CONFIGURED');
    if (secret.length < 32)
      issues.push('CHATBOT_PROXY_SECRET_MISSING_OR_SHORT');
    return {
      config,
      checks: {
        backendProxySecretConfigured: secret.length >= 32,
        databaseConfigurationComplete: config.configured,
      },
      issues,
      providerConnectionTested: false,
      frontendEnvironmentVerified: false,
    };
  }

  async updateChatbotConfig(
    superadminId: number,
    dto: UpdateChatbotConfigDto,
    clientInfo: ClientInfo,
  ) {
    const superadmin = await this.verifySuperadminPassword(
      superadminId,
      dto.superadminPassword,
    );
    const changedFields = Object.keys(dto).filter(
      (key) => key !== 'superadminPassword',
    );
    if (!changedFields.length)
      throw new BadRequestException('No hay cambios de configuracion');
    if (dto.apiKey !== undefined && dto.removeApiKey === true)
      throw new BadRequestException(
        'No puedes reemplazar y eliminar la clave a la vez',
      );

    let result: ReturnType<typeof publicAdminChatbotSettings>;
    try {
      result = await this.configRepository.manager.transaction(
        async (manager) => {
          // Serialize partial updates across processes without exposing a lock endpoint.
          await manager.query('SELECT pg_advisory_xact_lock($1)', [1796750000]);
          const repository = manager.getRepository(SystemConfig);
          const rows = await repository.findBy({
            key: In(CHATBOT_CONFIG_KEYS),
          });
          const current = parseChatbotSettings(
            Object.fromEntries(rows.map((row) => [row.key, row.value])),
          );
          if (
            dto.provider !== undefined &&
            dto.provider !== current.provider &&
            current.apiKey &&
            dto.apiKey === undefined &&
            dto.removeApiKey !== true
          )
            throw new BadRequestException(
              'Al cambiar de proveedor ingresa una nueva clave o elimina la anterior',
            );
          const next = {
            enabled: dto.enabled ?? current.enabled,
            provider: dto.provider ?? current.provider,
            model: dto.model ?? current.model,
            includeCatalog: dto.includeCatalog ?? current.includeCatalog,
            maxTokens: dto.maxTokens ?? current.maxTokens,
            apiKey:
              dto.removeApiKey === true ? '' : (dto.apiKey ?? current.apiKey),
          };
          if (next.enabled && !chatbotConfigured(next))
            throw new BadRequestException(
              'Para activar el asistente configura proveedor, clave y modelo validos',
            );
          const values: Record<string, string> = {
            CHATBOT_ENABLED: String(next.enabled),
            CHATBOT_PROVIDER: next.provider,
            CHATBOT_API_KEY: next.apiKey,
            CHATBOT_MODEL: next.model,
            CHATBOT_INCLUDE_CATALOG: String(next.includeCatalog),
            CHATBOT_MAX_TOKENS: String(next.maxTokens),
          };
          await repository.upsert(
            Object.entries(values).map(([key, value]) => ({
              key,
              value,
              category: ConfigCategory.INTEGRATIONS,
              description: 'Configuracion de la plantilla del asistente IA',
              isSecret: key === 'CHATBOT_API_KEY',
              updatedById: superadminId,
              updatedByName: superadmin.name,
            })),
            ['key'],
          );
          return publicAdminChatbotSettings(next);
        },
      );
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      // Driver exceptions can contain SQL parameters, including the API credential.
      throw new ServiceUnavailableException(
        'No se pudo guardar la configuracion del asistente',
      );
    }
    await this.auditService.logAction({
      action: AuditAction.SYSTEM_CONFIG_UPDATED,
      entity: 'SystemConfig',
      entityId: 'CHATBOT',
      performedBy: superadmin,
      ipAddress: clientInfo.ip,
      userAgent: clientInfo.userAgent,
      details: {
        changedFields,
        enabled: result.enabled,
        provider: result.provider,
        model: result.model,
        hasApiKey: result.hasApiKey,
      },
    });
    return { success: true, config: result };
  }

  /**
   * 🚨 ACTIVAR O DESACTIVAR MODO MANTENIMIENTO
   */
  async toggleMaintenance(
    superadminId: number,
    dto: ToggleMaintenanceDto,
    clientInfo: ClientInfo,
  ) {
    const superadmin = await this.verifySuperadminPassword(
      superadminId,
      dto.superadminPassword,
    );

    let modeConfig = await this.configRepository.findOne({
      where: { key: 'MAINTENANCE_MODE' },
    });

    if (!modeConfig) {
      modeConfig = this.configRepository.create({
        key: 'MAINTENANCE_MODE',
        value: String(dto.enabled),
        category: ConfigCategory.GENERAL,
        description:
          'Activa o desactiva el modo mantenimiento global de la plataforma',
      });
    } else {
      modeConfig.value = String(dto.enabled);
    }

    modeConfig.updatedById = superadminId;
    modeConfig.updatedByName = superadmin.name;
    await this.configRepository.save(modeConfig);

    // Mensaje de mantenimiento si fue provisto
    if (dto.message) {
      let msgConfig = await this.configRepository.findOne({
        where: { key: 'MAINTENANCE_MESSAGE' },
      });
      if (!msgConfig) {
        msgConfig = this.configRepository.create({
          key: 'MAINTENANCE_MESSAGE',
          value: dto.message,
          category: ConfigCategory.GENERAL,
          description:
            'Mensaje visible para comensales durante el modo mantenimiento',
        });
      } else {
        msgConfig.value = dto.message;
      }
      msgConfig.updatedById = superadminId;
      msgConfig.updatedByName = superadmin.name;
      await this.configRepository.save(msgConfig);
    }

    // Auditoría
    await this.auditService.logAction({
      action: AuditAction.MAINTENANCE_MODE_TOGGLED,
      entity: 'SystemConfig',
      entityId: 'MAINTENANCE_MODE',
      performedBy: superadmin,
      ipAddress: clientInfo.ip,
      userAgent: clientInfo.userAgent,
      details: {
        maintenanceMode: dto.enabled,
        customMessage: dto.message,
      },
    });

    return {
      success: true,
      message: `Modo mantenimiento ${dto.enabled ? 'ACTIVADO' : 'DESACTIVADO'} correctamente.`,
      maintenanceMode: dto.enabled,
      customMessage: dto.message,
    };
  }

  /**
   * 📡 CONSULTA RÁPIDA DE ESTADO DE MANTENIMIENTO (Pública / Interna)
   */
  async getMaintenanceStatus() {
    const modeConfig = await this.configRepository.findOne({
      where: { key: 'MAINTENANCE_MODE' },
    });
    const msgConfig = await this.configRepository.findOne({
      where: { key: 'MAINTENANCE_MESSAGE' },
    });

    const inMaintenance = modeConfig
      ? modeConfig.value.toLowerCase() === 'true'
      : false;
    const message = msgConfig ? msgConfig.value : 'Sistema operativo';

    return {
      inMaintenance,
      message,
    };
  }
}
