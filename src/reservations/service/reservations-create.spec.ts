import { DataSource } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import { Reservation } from '../entities/reservation.entity';
import { CreateReservationDto } from '../dto/create-reservation.dto';
import { ReservationsService } from './reservations.service';
import { PromotionsService } from '../../promotions/services/promotions.service';
import { SettingsService } from '../../settings/settings.service';

describe('Reservation calendar dates', () => {
  const input: CreateReservationDto = {
    eventDate: '2026-11-27',
    serviceStartTime: '20:00',
    guestsCount: 2,
    venueAddress: 'Av. Principal 123',
    city: 'Lima',
    acceptedTerms: true,
    acceptedPrivacy: true,
    items: [{ productId: 'product-1', quantity: 2 }],
  };
  function setup() {
    const manager = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'product-1',
          price: 10,
          isActive: true,
          isAvailable: true,
          category: { id: 'category-1' },
        },
      ]),
      create: jest.fn((_type: unknown, value: unknown) => value),
      save: jest.fn((value: Reservation) => Promise.resolve(value)),
    };
    const source = {
      transaction: jest.fn((callback: (value: unknown) => unknown) =>
        callback(manager),
      ),
    };
    const service = new ReservationsService(
      source as unknown as DataSource,
      {
        findActivePromotionForProduct: jest.fn().mockResolvedValue(null),
      } as unknown as PromotionsService,
      {
        totals: jest
          .fn()
          .mockResolvedValue({ total: 28.6, subtotal: 20, minimum: 10 }),
      } as unknown as SettingsService,
    );
    return { service, source, manager };
  }
  beforeEach(() =>
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T02:00:00Z')),
  );
  afterEach(() => jest.useRealTimers());

  it('accepts today in Lima and saves the selected day as a date-only string', async () => {
    const { service, manager } = setup();
    expect(await service.createReservation(7, input)).toMatchObject({
      eventDate: '2026-11-27',
      totalAmount: 28.6,
    });
    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({ eventDate: '2026-11-27' }),
    );
  });
  it('rejects past dates before accessing persistence', async () => {
    const { service, source } = setup();
    await expect(
      service.createReservation(7, { ...input, eventDate: '2026-11-26' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(source.transaction).not.toHaveBeenCalled();
  });
});
