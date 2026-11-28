import { BadRequestException } from '@nestjs/common';
import { SignupDto } from '../../auth/dto/signup.dto';
import { CreateCartDto } from '../../cart/dto/create-cart.dto';
import { ListSuperadminUsersDto } from '../../superadmin/users/dto/list-superadmin-users.dto';
import { CreateReservationDto } from '../../reservations/dto/create-reservation.dto';
import { createValidationPipe } from './validation.pipe';

describe('Production validation pipe', () => {
  const pipe = createValidationPipe();
  const signup = {
    name: 'Cliente',
    email: 'client@example.com',
    password: 'secure-test-password',
    acceptedTerms: true,
    acceptedPrivacy: true,
  };
  it.each(['false', 'true', 1, false])(
    'does not turn %p into accepted consent',
    async (acceptedTerms) => {
      await expect(
        pipe.transform(
          { ...signup, acceptedTerms },
          { type: 'body', metatype: SignupDto },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );
  it('accepts real boolean consents', async () => {
    await expect(
      pipe.transform(signup, { type: 'body', metatype: SignupDto }),
    ).resolves.toMatchObject(signup);
  });
  it('keeps explicit query conversion and correctly filters inactive accounts', async () => {
    await expect(
      pipe.transform(
        { isActive: 'false', limit: '5' },
        { type: 'query', metatype: ListSuperadminUsersDto },
      ),
    ).resolves.toMatchObject({ isActive: false, limit: 5 });
    await expect(
      pipe.transform(
        { isActive: 'other' },
        { type: 'query', metatype: ListSuperadminUsersDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it.each([0, -1, 1.5, '2', 2147483648])(
    'rejects invalid cart quantity %p',
    async (quantity) => {
      await expect(
        pipe.transform(
          { productId: '11111111-1111-4111-8111-111111111111', quantity },
          { type: 'body', metatype: CreateCartDto },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );
  const reservation = {
    eventDate: '2026-12-10',
    serviceStartTime: '15:30',
    guestsCount: 2,
    venueAddress: 'Av. Principal 123',
    city: 'Lima',
    acceptedTerms: true,
    acceptedPrivacy: true,
    items: [{ productId: '11111111-1111-4111-8111-111111111111', quantity: 2 }],
  };
  it.each([
    { eventDate: '2026-02-30' },
    { eventDate: '2026-12-10T00:00:00Z' },
    { serviceStartTime: '25:00' },
    { serviceStartTime: 'tomorrow' },
    { venueAddress: '   ' },
    { city: 'a'.repeat(101) },
  ])('rejects invalid reservation fields %p', async (patch) => {
    await expect(
      pipe.transform(
        { ...reservation, ...patch },
        { type: 'body', metatype: CreateReservationDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
