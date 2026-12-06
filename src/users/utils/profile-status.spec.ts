import { profileStatus } from './profile-status';

describe('Profile completeness', () => {
  it('lists missing fields in a stable order and does not consider consent', () => {
    expect(profileStatus({ name: 'Ana', email: 'ana@example.test' })).toEqual({
      profileComplete: false,
      missingProfileFields: ['phone', 'address'],
    });
  });
  it('requires nonblank values for each account field', () => {
    expect(
      profileStatus({
        name: '\t\n',
        email: '',
        phone: '\u00a0',
        address: null,
      }),
    ).toEqual({
      profileComplete: false,
      missingProfileFields: ['name', 'email', 'phone', 'address'],
    });
    expect(
      profileStatus({
        name: ' Ana ',
        email: 'ana@example.test',
        phone: '999888777',
        address: 'Lima',
      }),
    ).toEqual({
      profileComplete: true,
      missingProfileFields: [],
    });
  });
});
