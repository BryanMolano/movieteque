import { ForbiddenException, Injectable } from '@nestjs/common';
import { CreateMemberDto } from './dto/create-member.dto';
import { UpdateMemberDto } from './dto/update-member.dto';
import { User } from 'src/user/entities/user.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Member } from './entities/member.entity';
import { isUUID } from 'class-validator';
import { ValidRoles } from 'src/auth/interfaces/valid-roles.interface';

@Injectable()
export class MemberService 
{
  constructor(
    @InjectRepository(Member)
    private readonly memberRepository: Repository<Member>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,


  )
  {

  }
  create(createMemberDto: CreateMemberDto) 
  {
    return 'This action adds a new member';
  }

  findAll() 
  {
    return `This action returns all member`;
  }

  findOne(id: number) 
  {
    return `This action returns a #${id} member`;
  }


  remove(id: number) 
  {
    return `This action removes a #${id} member`;
  }
  
  async verifyMember(user: User, groupId:string):Promise<Member>
  {
    const{id}=user
    const member = await this.memberRepository.findOne({
      where:{
        user:{
          id:id
        },
        group:{
          id:groupId
        }
      }
    })
    if(!member)
    {

      throw new ForbiddenException('the user is not part from this group')
    }
    if(member.isBanned)
    {
      throw new ForbiddenException('you are banned from this group')
    }
    return member;
  }

  /** Los ids de quienes pueden ver una recomendación y su chat: los miembros de hoy, sin baneados ni invitados. */
  async whoCanSee(recommendationId: string): Promise<Set<string>>
  {
    if(!isUUID(recommendationId)) return new Set();
    const members = await this.memberRepository.find({
      where:{
        group:{ recommendations:{ id: recommendationId } },
        isBanned: false,
        role: In([ValidRoles.Admin, ValidRoles.User]),
      },
      relations:{ user: true },
    });
    return new Set(members.map(({user}) => user.id));
  }

  /** Quien está hoy en el grupo, aunque esté baneado. Quien salió no está, ni quien no ha aceptado la invitación. */
  findInGroup(userId: string, groupId: string)
  {
    return this.memberRepository.findOneBy({ user: { id: userId }, group: { id: groupId }, role: In([ValidRoles.Admin, ValidRoles.User]) });
  }

  // async update(id: string, updateMemberDto: UpdateMemberDto, user: User) 
  // {
  //   await this.findOne(id, user); 
  //   const updatedGroup = await this.groupRepository.preload({id: id, ...updateGroupDto});
  //   if(!updatedGroup) throw new NotFoundException('group not found')
  //   await this.groupRepository.save(updatedGroup);
  //   return updatedGroup;
  // }

}
