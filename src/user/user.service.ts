import { BadRequestException, ForbiddenException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { ILike, Not, Repository } from 'typeorm';
import { UpdateUserDto } from './dto/update-user.dto';
import { ACCOUNT_COLUMNS, User } from './entities/user.entity';
import { UserCodeService } from './user-code.service';
import { MailService } from 'src/mail/mail.service';
import { VerificationEmailDto } from './dto/verification-email.dto';

@Injectable()
export class UserService 
{
  private readonly logger = new Logger('GroupService');
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly mailService: MailService,
    private readonly userCodeService: UserCodeService,
  )
  {
  }

  async findAll(term: string, user:User) 
  {
    try
    {
      const users = await this.userRepository.find({
        where:{
          
          id: Not(user.id),
          username:ILike(`%${term}%`),
        },
        take: 20
      })
      return users;
    }
    catch(error)
    {
      this.handleDBExceptions(error)
    }
  }

  async findOne(term: string) 
  {
    try
    {
      const userfound = await this.userRepository.findOne({
        where:{
          // id: Not(user.id),
          username:ILike(`%${term}%`)
        },
      })
      return userfound;
    }
    catch(error)
    {
      this.handleDBExceptions(error)
    }
  }

  async update(user:User, updateUserDto : UpdateUserDto, imgUrl: string) 
  {
    try
    {
      if(updateUserDto.username)
      {
        const userWithSameUsername = await this.userRepository.findOne({
          where:{
            username: updateUserDto.username,
            id: Not(user.id) 
          }
        })
        if(userWithSameUsername) throw new BadRequestException('username already exists')
      }
      if(updateUserDto.oldPassword && updateUserDto.newPassword)
      {
        const newPasswordEncrypted = bcrypt.hashSync(updateUserDto.newPassword, 10);

        const userWithPassword = await this.userRepository.findOne({
          where: {id:user.id},
          select:['id', 'password', 'username', 'description', 'imgUrl']
        });
        if(!userWithPassword) throw new NotFoundException('user not found')
        if(!bcrypt.compareSync(updateUserDto.oldPassword, userWithPassword?.password)) throw new BadRequestException('the old password is not correct')

        else
        {
          const updatedUser = await this.userRepository.preload({id: user.id, 
            password: newPasswordEncrypted, 
            description: updateUserDto.description, 
            username: updateUserDto.username,
            imgUrl,
          })
          if(!updatedUser) throw new NotFoundException('user not found')
          await this.userRepository.save(updatedUser);
          return await this.findAccount(user.id);
        }
      }
      const updatedUser = await this.userRepository.preload({id: user.id, 
        description: updateUserDto.description, 
        username: updateUserDto.username,
        imgUrl,
      })
      if(!updatedUser) throw new NotFoundException('user not found')
      await this.userRepository.save(updatedUser);
      return await this.findAccount(user.id);
    }
    catch(error)
    {
      if(error instanceof BadRequestException || error instanceof NotFoundException)
        throw error;
      this.handleDBExceptions(error)
    }
  }

  async findOneId(id: string) 
  {
    try
    {
      const userfound = await this.userRepository.findOne({
        where:{
          id: id
        },
        select: ['id', 'username', 'imgUrl', 'description', 'createdAt'],
      })
      return userfound;
    }
    catch(error)
    {
      this.handleDBExceptions(error)
    }
  }

  /** Con el correo y las preferencias: solo para responderle a esa misma persona o para escribirle. */
  findAccount(id: string)
  {
    return this.userRepository.findOne({ where: { id }, select: ACCOUNT_COLUMNS });
  }

  private handleDBExceptions(error) 
  {
    if(error instanceof BadRequestException) throw error
    if(error instanceof ForbiddenException) throw error
    throw new InternalServerErrorException('Unexpected error occurred, check server logs');
  }


  async sendVerificationEmail(user: User)
  {
    try 
    {
      const verificationCode= await this.userCodeService.create(user.id, 'verifyEmail');
      // await this.mailService.sendPlainTextEmail(
      //   user.email,
      //   `MOVIETEQUE - Email verification code for: ${user.username}`,
      //   `Your verification code is: ${verificationCode}`
      // )
      // await this.mailService.sendHtmlEmail(
      //   user.email,
      //   'Movieteque - password recuperation token',
      //   ' PASSWORD RECUPERATION',
      //   `
      //     <p>Hola <b>${user.username}</b>,</p>
      //     <p>Tu código de seguridad para verificar tu cuenta:</p>
      //     <div style="background-color: #222; padding: 15px; text-align: center; font-size: 24px; font-weight: bold; letter-spacing: 5px; border: 1px solid #555; margin: 20px 0;">
      //       ${verificationCode}
      //     </div>
      //     <p>Si no solicitaste esto, puedes ignorar este mensaje.</p>
      //   ` 
      // )
      await this.mailService.sendHtmlEmail(
        user.email,
        'Movieteque - codigo de verificacion',
        'CODIGO DE VERIFICACION',
        `
          <p>Hola <b>${user.username}</b>,</p>
          <p>Tu código de seguridad para verificar tu cuenta es:</p>
          
          <div style="background-color: #0B2833; color: #CBD3D6; padding: 15px; text-align: center; font-size: 24px; font-weight: bold; letter-spacing: 5px; border: 2px solid #617B85; box-shadow: 4px 4px 0px #595149; margin: 25px 0;">
            ${verificationCode}
          </div>
          
          <p>El código vence en 15 minutos. Si no solicitaste esto, puedes ignorar este mensaje.</p>
        ` 
      )
    }
    catch (error) 
    {
      this.handleDBExceptions(error);
    }
  }
  async verificationEmail(verificationEmailDto: VerificationEmailDto, user: User)
  {
    try 
    {
      const {verificationCode}= verificationEmailDto;
      await this.userCodeService.verify(user.id, 'verifyEmail', verificationCode);
      await this.userRepository.update(user.id, { isEmailVerified: true, verificationCode: null });
      return await this.findAccount(user.id);
    }
    catch (error) 
    {
      this.handleDBExceptions(error);
    }
  }

  async activateDesactivateNotifications ( user: User )
  {
    try 
    {
      await this.userRepository.update(user.id, { isNotificationEnable: !user.isNotificationEnable });
      return await this.findAccount(user.id);
    }
    catch (error) 
    {
      this.handleDBExceptions(error);
    }
  }
}
