import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { hashSync } from 'bcryptjs';
import { Repository } from 'typeorm';
import { UsersService } from './users.service';
import { User } from '../entities/user.entity';
import { Role } from '../../roles/entities/role.entity';

describe('Administrative account deletion', () => {
  function setup() {
    const repository = {
      findOne: jest.fn().mockResolvedValue({
        id: 1,
        password: hashSync('test-password', 4),
        role: { name: 'superadmin' },
      }),
      findOneBy: jest.fn().mockResolvedValue({ id: 2 }),
      softRemove: jest.fn().mockResolvedValue({ id: 2 }),
    };
    return {
      service: new UsersService(
        repository as unknown as Repository<User>,
        {} as Repository<Role>,
      ),
      repository,
    };
  }
  it('never deletes the requesting superadmin', async () => {
    const { service, repository } = setup();
    await expect(service.remove(1, 1, 'test-password')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repository.softRemove).not.toHaveBeenCalled();
  });
  it.each(['', 'wrong-password'])(
    'requires a valid fresh password (%s)',
    async (password) => {
      const { service, repository } = setup();
      await expect(service.remove(2, 1, password)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(repository.softRemove).not.toHaveBeenCalled();
    },
  );
  it('allows a confirmed soft deletion of another account', async () => {
    const { service, repository } = setup();
    await expect(service.remove(2, 1, 'test-password')).resolves.toMatchObject({
      id: 2,
    });
    expect(repository.softRemove).toHaveBeenCalledWith({ id: 2 });
  });
});
