import { Injectable } from '@nestjs/common';

interface ReasoningMetadata {
  mandatory?: boolean;
  supported_efforts?: string[];
}

/** Only public model metadata is cached; credentials and replies never are. */
@Injectable()
export class ChatbotModelPolicyService {
  private models = new Map<string, ReasoningMetadata>();
  private expiresAt = 0;
  private refresh?: Promise<void>;

  private async load() {
    try {
      const response = await fetch('https://openrouter.ai/api/v1/models', {
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error('Metadata unavailable');
      const body = (await response.json()) as {
        data?: { id: string; reasoning?: ReasoningMetadata }[];
      };
      if (!Array.isArray(body.data)) throw new Error('Invalid metadata');
      this.models = new Map(
        body.data
          .filter((item) => typeof item.id === 'string')
          .map((item) => [item.id, item.reasoning ?? {}]),
      );
      this.expiresAt = Date.now() + 300_000;
    } catch {
      this.expiresAt = Date.now() + 30_000;
    }
  }

  async forOpenRouter(
    model: string,
  ): Promise<{ exclude: true; effort?: 'none' | 'minimal' | 'low' }> {
    if (Date.now() >= this.expiresAt) {
      this.refresh ??= this.load().finally(() => {
        this.refresh = undefined;
      });
      await this.refresh;
    }
    const metadata = this.models.get(model);
    if (!metadata) return { exclude: true };
    if (metadata.mandatory === true) {
      const effort = (['minimal', 'low'] as const).find((item) =>
        metadata.supported_efforts?.includes(item),
      );
      return { exclude: true, ...(effort ? { effort } : {}) };
    }
    return { effort: 'none', exclude: true };
  }
}
