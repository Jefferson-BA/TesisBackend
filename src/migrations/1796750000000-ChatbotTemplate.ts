import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChatbotTemplate1796750000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    const values = {
      CHATBOT_ENABLED: 'false',
      CHATBOT_PROVIDER: 'openrouter',
      CHATBOT_API_KEY: '',
      CHATBOT_MODEL: '',
      CHATBOT_SYSTEM_PROMPT:
        'Eres un asistente virtual. Responde de forma clara y amable en español. Si no tienes información suficiente, indícalo y solicita aclaraciones.',
      CHATBOT_INCLUDE_CATALOG: 'true',
      CHATBOT_MAX_TOKENS: '500',
    };
    for (const [key, value] of Object.entries(values))
      await runner.query(
        `INSERT INTO system_configs (key, value, category, description, "isSecret")
        VALUES ($1, $2, 'INTEGRATIONS', 'Configuracion de la plantilla del asistente IA', $3)
        ON CONFLICT (key) DO NOTHING`,
        [key, value, key === 'CHATBOT_API_KEY'],
      );
    await runner.query(
      `UPDATE system_configs SET "isSecret"=true WHERE key='CHATBOT_API_KEY'`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    // Preserve owner-entered credentials and instructions even on rollback.
    await runner.query(
      `UPDATE system_configs SET value='false' WHERE key='CHATBOT_ENABLED'`,
    );
  }
}
