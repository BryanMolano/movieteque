import { Member } from "src/member/entities/member.entity";
import {Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn} from "typeorm";

// De otra persona solo se ve lo que no lleva select: false. Lo demás hay que pedirlo por su nombre (ver findAccount en user.service)
@Entity('users')
export class User
{
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'text',
    unique: true,
    select: false,
  })
  email: string;

  @Column({
    type: 'varchar',
    nullable: true,
    unique: true,
    select: false,
  })
  googleId: string;

  @Column({
    type: 'text',
    nullable: true,
    select: false,
  })
  password: string;

  @Column({
    type: 'text',
    unique: true,
  })
  username: string;

  @Column({
    type: 'text',
    nullable: true,
  })
  imgUrl: string;

  @Column({
    type: 'text',
    nullable: true,
  })
  description: string;

  @OneToMany(() => Member,
    member => member.user,
    {cascade: true })
  members?: Member[];

  @CreateDateColumn({ type: 'timestamptz', select: false })
  createdAt: Date;

  @UpdateDateColumn({ type:'timestamptz', select: false })
  updatedAt: Date;

  @Column({
    type: 'text',
    nullable: true,
    select: false,
  })
  resetPasswordToken?: string | null;

  @Column({
    type: 'timestamptz',
    nullable: true,
    select: false,
  })
  resetPasswordExpiresAt?: Date | null;

  @Column({
    type: 'int',
    default: 0,
    select: false,
  })
  resetPasswordAttempts: number;

  @Column({
    type: 'boolean',
    default: false,
    select: false,
  })
  isEmailVerified: boolean;

  @Column({
    type: 'boolean',
    default: true,
    select: false,
  })
  isNotificationEnable: boolean;

  @Column({
    type: 'text',
    nullable: true,
    select: false,
  })
  verificationCode?: string | null;

  @Column({
    type: 'timestamptz',
    nullable: true,
    select: false,
  })
  verificationCodeExpiresAt?: Date | null;

  @Column({
    type: 'int',
    default: 0,
    select: false,
  })
  verificationCodeAttempts: number;
}

/** Lo que cada persona ve de su propia cuenta. Ni la contraseña ni los códigos salen nunca. */
export const ACCOUNT_COLUMNS: (keyof User)[] = [
  'id', 'email', 'username', 'imgUrl', 'description', 'createdAt', 'updatedAt', 'isEmailVerified', 'isNotificationEnable',
];
