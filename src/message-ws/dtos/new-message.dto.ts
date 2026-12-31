import { IsNotEmpty, IsString, IsUUID, Matches } from 'class-validator';

export class NewMessageDto 
{

  @IsString()
  @Matches(/\S/, {message: 'the message is empty'})
  message:string;

  @IsUUID()
  @IsNotEmpty()
  recommendationId:string;

}
