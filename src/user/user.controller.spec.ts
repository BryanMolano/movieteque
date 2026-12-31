import { Test } from '@nestjs/testing';
import { UserController } from './user.controller';

describe('UserController', () =>
{
  it('should be defined', async () =>
  {
    const module = await Test.createTestingModule({ controllers: [UserController] }).useMocker(() => ({})).compile();
    expect(module.get(UserController)).toBeDefined();
  });
});
