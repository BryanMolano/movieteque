import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { LessThan, MoreThan, Repository } from 'typeorm';
import { User } from './entities/user.entity';

const VALID_MINUTES = 15;
const MAX_ATTEMPTS = 5;

// La página coloca cada error según las palabras del mensaje: «token» en recuperar la contraseña y «code» en verificar el correo
const kinds = {
  resetPassword: {
    code: 'resetPasswordToken',
    expiresAt: 'resetPasswordExpiresAt',
    attempts: 'resetPasswordAttempts',
    name: 'the recuperation token',
    missing: 'there is no password reset request for this account',
  },
  verifyEmail: {
    code: 'verificationCode',
    expiresAt: 'verificationCodeExpiresAt',
    attempts: 'verificationCodeAttempts',
    name: 'the verification code',
    missing: 'there is no verification code for this user',
  },
} as const;

/** Los códigos de 6 cifras que se envían por correo. Vencen a los 15 minutos y se anulan al quinto intento fallido. */
@Injectable()
export class UserCodeService
{
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  )
  {
  }

  /** Guarda cifrado un código nuevo y lo devuelve para enviarlo. El anterior deja de servir. */
  async create(userId: string, kind: keyof typeof kinds)
  {
    const { code, expiresAt, attempts } = kinds[kind];
    const newCode = crypto.randomInt(100000, 1000000).toString();
    await this.userRepository.update(userId, {
      [code]: bcrypt.hashSync(newCode, 10),
      [expiresAt]: new Date(Date.now() + VALID_MINUTES * 60000),
      [attempts]: 0,
    } as Partial<User>);
    return newCode;
  }

  /** Lanza un error si el código no es el que se envió, si ya venció o si gastó sus intentos. */
  async verify(userId: string, kind: keyof typeof kinds, codeToCheck: string)
  {
    const { code, expiresAt, attempts, name, missing } = kinds[kind];
    const hash = (await this.userRepository.findOne({ where: { id: userId }, select: ['id', code] }))?.[code];
    if(!hash) throw new BadRequestException(missing);

    // El intento se cuenta en la base antes de comparar: así no se cuelan más de 5 aunque lleguen todos a la vez
    const { affected } = await this.userRepository.increment({
      id: userId,
      [code]: hash,
      [expiresAt]: MoreThan(new Date()),
      [attempts]: LessThan(MAX_ATTEMPTS),
    }, attempts, 1);
    if(!affected) throw new BadRequestException(`${name} expired or had too many failed attempts, request a new one`);
    if(!bcrypt.compareSync(codeToCheck, hash)) throw new BadRequestException(`${name} is incorrect`);
  }
}
