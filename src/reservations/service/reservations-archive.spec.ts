import { NotFoundException } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { ReservationsService } from './reservations.service';
import { Reservation } from '../entities/reservation.entity';
import { ReservationStatus } from '../enums/reservations.enums';
import { PromotionsService } from '../../promotions/services/promotions.service';
import { SettingsService } from '../../settings/settings.service';

describe('Archiving reservations in the admin list', () => {
  function setup(
    status = ReservationStatus.COMPLETED,
    archivedAt: Date | null = null,
  ) {
    const reservation = {
      id: 66,
      userId: 7,
      status,
      adminArchivedAt: archivedAt,
    };
    const repository = {
      findOneBy: jest.fn().mockResolvedValue(reservation),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      find: jest.fn().mockResolvedValue([reservation]),
    };
    const source = {
      getRepository: jest.fn(() => repository),
      transaction: jest.fn(),
    };
    const service = new ReservationsService(
      source as unknown as DataSource,
      {} as PromotionsService,
      {} as SettingsService,
    );
    return { service, source, repository, reservation };
  }

  it.each([
    ReservationStatus.COMPLETED,
    ReservationStatus.FULLY_PAID,
    ReservationStatus.APPROVED,
  ])(
    'archives %s without cancelling the reservation or changing payment records',
    async (status) => {
      const { service, source, repository, reservation } = setup(status);
      await expect(service.remove(66)).resolves.toMatchObject({ id: 66 });
      expect(repository.update).toHaveBeenCalledWith(66, {
        adminArchivedAt: expect.any(Date) as Date,
      });
      expect(reservation.status).toBe(status);
      expect(source.getRepository).toHaveBeenCalledTimes(1);
      expect(source.getRepository).toHaveBeenCalledWith(Reservation);
      expect(source.transaction).not.toHaveBeenCalled();
    },
  );

  it('excludes archived reservations from all admin status filters', async () => {
    const { service, repository } = setup();
    for (const status of [undefined, 'active', 'completed']) {
      await service.findAllAdmin(status);
      expect(repository.findAndCount).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            adminArchivedAt: IsNull(),
          }) as object,
        }),
      );
    }
  });

  it('keeps archived reservations in the customer history', async () => {
    const { service, repository } = setup(
      ReservationStatus.COMPLETED,
      new Date(),
    );
    await expect(service.findAll(7)).resolves.toHaveLength(1);
    expect(repository.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 7 } }),
    );
  });

  it('is idempotent and rejects unknown IDs', async () => {
    const { service, repository } = setup(
      ReservationStatus.COMPLETED,
      new Date(),
    );
    await service.remove(66);
    expect(repository.update).not.toHaveBeenCalled();
    repository.findOneBy.mockResolvedValue(null);
    await expect(service.remove(999)).rejects.toThrow(NotFoundException);
  });
});
