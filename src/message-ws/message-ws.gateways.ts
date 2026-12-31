import { JwtService } from "@nestjs/jwt";
import { UsePipes, ValidationPipe } from "@nestjs/common";
import { WebSocketGateway, OnGatewayConnection, OnGatewayDisconnect, WebSocketServer, SubscribeMessage, WsException } from "@nestjs/websockets";
import { JwtPayload } from "src/auth/interfaces/jwt-payload.interface";
import { NewMessageDto } from "./dtos/new-message.dto";
import { MessageWsService } from "./message-ws.service";
import { DefaultEventsMap, Server, Socket } from 'socket.io';
import { User } from "src/user/entities/user.entity";
import { MemberService } from "src/member/member.service";
import { getAllowedOrigins } from "src/common/cors-origins";

interface SocketData
{
  // Falta mientras no se haya comprobado la sesión
  user?: User;
}
export type AuthenticatedSocket = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;

@WebSocketGateway({ 
  cors: {
    origin: getAllowedOrigins(),
    credentials: true
  } 
})
export class MessageWsGateway implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() wss: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;

  constructor(
    private readonly messageWsService: MessageWsService,
    private readonly memberService: MemberService,
    private readonly jwtService: JwtService,
  )
  {
  }


  async handleConnection(client: AuthenticatedSocket)
  {
    const token = client.handshake.auth.token as string;
    let payload: JwtPayload;
    try
    {
      payload = this.jwtService.verify(token);
      const user = await this.messageWsService.assignUserToSocket(payload.id);
      client.data.user = user;
      client.emit('connection-ready')
    }
    catch (error)
    {
      client.disconnect();
      return;
    }
  }

  handleDisconnect(client: AuthenticatedSocket)
  {
    if(client.data.user)
    {
      //implicitamente se borra creo
      console.log(`Usuario desconectado: ${client.data.user.username}`);
    }
  }

  @SubscribeMessage('join-room')
  async onJoinRoom(client:AuthenticatedSocket, recommendationId: string)
  {
    await this.membersWith(client, recommendationId);
    await client.join(recommendationId);
    console.log(`${client.data.user?.username} entered the chat of the recommendation with dis id: ${recommendationId}`);
  }

  @SubscribeMessage('leave-room')
  async onExitRoom(client:AuthenticatedSocket, recommendationId: string)
  {
    await client.leave(recommendationId);
    console.log(`${client.data.user?.username} exited the chat of the recommendation with dis id: ${recommendationId}`);
  }

  @SubscribeMessage('message-from-client')
  @UsePipes(new ValidationPipe({ exceptionFactory: () => new WsException('the message is not valid') }))
  async onMessageFromClient(client: AuthenticatedSocket, payload: NewMessageDto)
  {
    const members = await this.membersWith(client, payload.recommendationId);
    const message = await this.messageWsService.createMessage(client, payload);
    // A quien salió o fue baneado con el chat abierto ya no le llega, y se saca de la sala
    for(const socket of await this.wss.in(payload.recommendationId).fetchSockets())
    {
      if(socket.data.user && members.has(socket.data.user.id)) socket.emit('message-from-server', message);
      else socket.leave(payload.recommendationId);
    }
  }

  /** Quiénes están en ese chat, o un error si quien pregunta no es uno de ellos. */
  private async membersWith(client: AuthenticatedSocket, recommendationId: string)
  {
    const members = await this.memberService.whoCanSee(recommendationId);
    if(!client.data.user || !members.has(client.data.user.id)) throw new WsException('the user is not part from this group');
    return members;
  }
}
