import { Test } from '@nestjs/testing';
import { UserService } from './user.service';

describe('UserService', () =>
{
  it('should be defined', async () =>
  {
    const module = await Test.createTestingModule({ providers: [UserService] }).useMocker(() => ({})).compile();
    expect(module.get(UserService)).toBeDefined();
  });
});
