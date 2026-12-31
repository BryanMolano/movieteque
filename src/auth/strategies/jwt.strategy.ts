import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ACCOUNT_COLUMNS, User } from 'src/user/entities/user.entity';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy)
{

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    configService: ConfigService,
  )
  {
    super({
      secretOrKey: configService.get('JWT_SECRET') || 'secretKey',
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
    });
  }

  async validate(payload: JwtPayload): Promise<User>
  {
    const { id } = payload;
    const user = await this.userRepository.findOne({ where: { id }, select: ACCOUNT_COLUMNS });
    if (!user)
    {
      throw new UnauthorizedException('token not valid');
    }
    return user;
  }
}

