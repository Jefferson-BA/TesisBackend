import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  CHATBOT_KEY_PATTERN,
  ChatbotProvider,
} from '../../../chatbot/config/chatbot-settings';

export class UpdateChatbotConfigDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  superadminPassword!: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  enabled?: boolean;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsEnum(ChatbotProvider)
  provider?: ChatbotProvider;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(CHATBOT_KEY_PATTERN, {
    message: 'La clave API debe ser una clave nueva valida, nunca una mascara',
  })
  apiKey?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  removeApiKey?: boolean;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(200)
  @Matches(/^(?:[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199})?$/)
  model?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  includeCatalog?: boolean;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsInt()
  @Min(64)
  @Max(4096)
  maxTokens?: number;
}
