import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../../src/auth/auth-user';
import { EyeRecordsService } from '../../src/modules/eye-records/eye-records.service';

/** The eye-health form is health data: no consent (when enforced), no write. */
describe('EyeRecordsService.create health-data consent', () => {
  const user = { id: 'user-1' } as AuthUser;
  const dto = { fullName: 'Test Patient', phone: '+254700000000' };

  it('refuses before touching the database when consent is missing', async () => {
    const from = jest.fn();
    const consents = { assertHealthConsent: jest.fn().mockRejectedValue(new ForbiddenException()) };
    const service = new EyeRecordsService(
      { client: { from } } as never,
      {} as never,
      consents as never,
    );

    await expect(service.create(user, dto as never)).rejects.toBeInstanceOf(ForbiddenException);
    expect(consents.assertHealthConsent).toHaveBeenCalledWith(user);
    expect(from).not.toHaveBeenCalled();
  });
});
