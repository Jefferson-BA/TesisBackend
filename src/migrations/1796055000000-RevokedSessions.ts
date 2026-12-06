import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

export class RevokedSessions1796055000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!(await runner.hasTable('revoked_sessions'))) {
      await runner.createTable(
        new Table({
          name: 'revoked_sessions',
          columns: [
            { name: 'id', type: 'varchar', length: '64', isPrimary: true },
            { name: 'expiresAt', type: 'timestamptz' },
            { name: 'createdAt', type: 'timestamptz', default: 'now()' },
          ],
        }),
      );
      await runner.createIndex(
        'revoked_sessions',
        new TableIndex({
          name: 'IDX_revoked_sessions_expiresAt',
          columnNames: ['expiresAt'],
        }),
      );
    }
  }
  async down(runner: QueryRunner) {
    await runner.dropTable('revoked_sessions');
  }
}
