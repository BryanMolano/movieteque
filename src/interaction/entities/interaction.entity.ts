import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from "typeorm";
import { Member } from "src/member/entities/member.entity";
import { Recommendation } from "src/recommendation/entities/recommendation.entity";
import { User } from "src/user/entities/user.entity";

export enum InteractionState
{
  UNSEEN = 'UNSEEN',
  SEEN = 'SEEN',
  SKIPPED = 'SKIPPED',
}

export enum InteractionType
{
  PRIVATE= 'PRIVATE',
  PUBLIC= 'PUBLIC',
}

@Entity('interactions')
// @Index(['member', 'recommendation'], {unique: true})
// la idea es que un miembro pueda poner varias interacciones, ya sea una publica y una privada o varias , da igual
export class Interaction
{
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'text',
    nullable: true,
  })
  response: string;

  @Column({
    type:'decimal',
    precision: 3,
    scale: 2,
    nullable: true,
  })
  rating: number;

  // Queda vacío cuando quien la escribió sale del grupo
  @ManyToOne(() => Member,
    {
      onDelete: 'CASCADE'
    }
  )
  @JoinColumn({name: 'member_id'})
  member: Member | null;

  // Quién la escribió, siga o no en el grupo. Falta en las que guardó la API antes de tener esta columna: ver authorOf
  @ManyToOne(() => User)
  @JoinColumn({name: 'user_id', foreignKeyConstraintName: 'FK_interactions_user'})
  user: User;

  @ManyToOne(() => Recommendation,
    {
      onDelete: 'CASCADE'
    }
  )
  @JoinColumn({name: 'recommendation_id'})
  recommendation: Recommendation;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @CreateDateColumn({ type: 'timestamptz' }) 
  createdAt: Date;

  @Column({
    type: 'enum',
    enum: InteractionState,
    default: InteractionState.UNSEEN
  })
  state: InteractionState;

  @Column({
    type: 'enum',
    enum: InteractionType,
    default: InteractionType.PRIVATE,
  })
  type: InteractionType;

  @Column({
    type:'int',
    nullable: false,
  })
  number:number;
}

/** Quién escribió una reseña. Necesita las relaciones user y member.user. */
export const authorOf = ({ user, member }: Interaction) => user ?? member?.user;

/** Las condiciones para buscar lo que escribió una persona. */
export const writtenBy = (userId: string) => [{ user: { id: userId } }, { member: { user: { id: userId } } }];
