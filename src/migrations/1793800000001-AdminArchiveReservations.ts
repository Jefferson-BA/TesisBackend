import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AdminArchiveReservations1793800000001 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasColumn('reservations', 'adminArchivedAt'))) {
      await runner.addColumn(
        'reservations',
        new TableColumn({
          name: 'adminArchivedAt',
          type: 'timestamptz',
          isNullable: true,
        }),
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.dropColumn('reservations', 'adminArchivedAt');
  }
}
