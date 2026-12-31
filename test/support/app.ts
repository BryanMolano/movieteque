import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpService } from '@nestjs/axios';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, Socket } from 'socket.io-client';
import { AppModule } from 'src/app.module';
import { FileService } from 'src/file/file.service';
import { Group } from 'src/group/entities/group.entity';
import { Interaction } from 'src/interaction/entities/interaction.entity';
import { MailService } from 'src/mail/mail.service';
import { Member } from 'src/member/entities/member.entity';
import { MessageWsGateway } from 'src/message-ws/message-ws.gateways';
import { Message } from 'src/recommendation/entities/message.entity';
import { Recommendation } from 'src/recommendation/entities/recommendation.entity';
import { User } from 'src/user/entities/user.entity';
import { DataSource, QueryRunner } from 'typeorm';
import { connect } from './connect';

export const PASSWORD = 'Prueba123';

/** Las películas de las pruebas. La API guarda una sola vez cada id. */
const MOVIES = { 'Parásitos': 496243, 'Oldboy': 670, 'Titane': 630240, 'Paddington 2': 346648, 'La más comentada': 1 };

/** Lo que se espera para dar por hecho que algo no llegó. Lo que sí llega tarda unos 20 ms. */
const QUIET = 300;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Answer<T>
{
  status: number;
  body: T;
}
export interface Failure
{
  message: string | string[];
}
export interface Email
{
  to: string;
  subject: string;
  html: string;
}

/** La API entera, con su propia base de datos y sin salir a internet. */
export class TestApp
{
  /** Los correos que se habrían enviado. */
  readonly emails: Email[] = [];
  /** Las fotos que se habrían borrado del almacenamiento. */
  readonly deletedPhotos: string[] = [];
  /** Datos privados de otra persona que salieron en alguna respuesta. Siempre debe estar vacío. */
  readonly leaks = new Set<string>();
  /** Sin iniciar sesión. */
  readonly visitor = new Visitor(this);
  url: string;

  private nest: INestApplication<Server>;
  private rows = 0;

  static async start()
  {
    const app = new TestApp();
    await app.createDatabase();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService).useValue({
        sendHtmlEmail: (to: string, subject: string, _title: string, html: string) =>
        {
          app.emails.push({ to, subject, html });
          return Promise.resolve(true);
        },
      })
      .overrideProvider(FileService).useValue({
        uploadProfileImage: () => Promise.resolve(`https://fotos.example/profiles/${crypto.randomUUID()}.webp`),
        deleteProfileImage: (file: string) =>
        {
          app.deletedPhotos.push(file);
          return Promise.resolve();
        },
      })
      .overrideProvider(HttpService).useValue({
        get: () =>
        {
          throw new Error('las pruebas no salen a internet');
        },
      })
      .compile();

    // Igual que en src/main.ts
    app.nest = module.createNestApplication({ logger: false });
    app.nest.setGlobalPrefix('api');
    app.nest.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.nest.listen(0, '127.0.0.1');
    app.url = `http://127.0.0.1:${(app.nest.getHttpServer().address() as AddressInfo).port}`;
    app.countRows();
    return app;
  }

  async stop()
  {
    await this.nest?.close();
  }

  /** Consulta directa a la base, para preparar un caso o ver qué quedó guardado. */
  sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]>
  {
    return this.nest.get(DataSource).query<T[]>(query, params);
  }

  /** Cuántas filas le pidió la API a la base mientras se hacía algo. */
  async rowsReadBy(action: () => Promise<unknown>)
  {
    const before = this.rows;
    await action();
    return this.rows - before;
  }

  /** Registra a alguien con el correo ya verificado. */
  async register(username: string)
  {
    const email = `${username}@example.com`;
    const { status, body } = await this.visitor.post<{ id: string; token: string }>('/auth/register', { username, email, password: PASSWORD });
    if (status !== 201) throw new Error(`no se pudo registrar a ${username}: ${JSON.stringify(body)}`);
    await this.sql('UPDATE users SET "isEmailVerified" = true WHERE id = $1', [body.id]);
    return new Person(this, body.id, username, email, body.token);
  }

  /** El último código de 6 cifras que se le mandó a un correo. */
  lastCode(email: string)
  {
    const code = this.emails.filter(({ to }) => to === email).at(-1)?.html.match(/(?<![#\w])\d{6}(?!\w)/)?.[0];
    if (!code) throw new Error(`no se le envió ningún código a ${email}`);
    return code;
  }

  isInChat(socket: Socket, recommendationId: string)
  {
    return Boolean(this.nest.get(MessageWsGateway).wss.sockets.adapter.rooms.get(recommendationId)?.has(socket.id!));
  }

  private async createDatabase()
  {
    const server = await connect();
    await server.query(`CREATE DATABASE "${process.env.DB_NAME}"`);
    await server.destroy();
  }

  private countRows()
  {
    const database = this.nest.get(DataSource);
    const createQueryRunner = database.createQueryRunner.bind(database) as DataSource['createQueryRunner'];
    database.createQueryRunner = (mode) =>
    {
      const runner = createQueryRunner(mode);
      const query = runner.query.bind(runner) as (...args: unknown[]) => Promise<unknown[] | { records: unknown[] }>;
      runner.query = (async (...args: unknown[]) =>
      {
        const result = await query(...args);
        this.rows += (Array.isArray(result) ? result : result.records).length;
        return result;
      }) as QueryRunner['query'];
      return runner;
    };
  }
}

/** Alguien que usa la API desde el navegador. */
export class Visitor
{
  constructor(protected readonly app: TestApp, readonly id?: string, protected readonly token?: string)
  {
  }

  get<T = Failure>(path: string)
  {
    return this.request<T>('GET', path);
  }

  post<T = Failure>(path: string, body: object = {})
  {
    return this.request<T>('POST', path, body);
  }

  patch<T = Failure>(path: string, body: object)
  {
    return this.request<T>('PATCH', path, body);
  }

  delete<T = Failure>(path: string)
  {
    return this.request<T>('DELETE', path);
  }

  private async request<T>(method: string, path: string, body?: object): Promise<Answer<T>>
  {
    const isForm = body instanceof FormData;
    const response = await fetch(`${this.app.url}/api${path}`, {
      method,
      headers: {
        ...(this.token && { authorization: `Bearer ${this.token}` }),
        ...(body && !isForm && { 'content-type': 'application/json' }),
      },
      body: isForm ? body : body && JSON.stringify(body),
    });
    const text = await response.text();
    const answer = parse(text);
    // Al registrarse o entrar, la persona de la respuesta es quien pregunta
    const viewer = this.id ?? (path.startsWith('/auth/') ? (answer as User | null)?.id : undefined);
    const route = path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id');
    findLeaks(answer, viewer).forEach((leak) => this.app.leaks.add(`${method} ${route} → ${leak}`));
    return { status: response.status, body: answer as T };
  }
}

/** Una persona registrada. */
export class Person extends Visitor
{
  constructor(app: TestApp, readonly id: string, readonly username: string, readonly email: string, readonly token: string)
  {
    super(app, id, token);
  }

  async createGroup(name = 'Cine de los jueves', type: 'PRIVATE' | 'PUBLIC' = 'PRIVATE')
  {
    return (await this.post<Group>('/group', { name, type })).body.id;
  }

  /** Trae a otras personas al grupo con el enlace de invitación. */
  async bring(groupId: string, ...people: Person[])
  {
    const response = await fetch(`${this.app.url}/api/group/${groupId}/invitation-link`, { headers: { authorization: `Bearer ${this.token}` } });
    const jwt = await response.text();
    for (const person of people) await person.post('/group/joinbylink', { jwt });
  }

  async memberId(groupId: string, person: Person = this)
  {
    const [member] = await this.app.sql<{ id: string }>('SELECT id FROM members WHERE group_id = $1 AND user_id = $2', [groupId, person.id]);
    return member?.id;
  }

  async recommend(groupId: string, movieName: keyof typeof MOVIES = 'Parásitos', message?: string)
  {
    const { status, body } = await this.post<Recommendation>(`/recommendation/${groupId}`, {
      movieId: MOVIES[movieName], moviePoster: '/poster.jpg', movieName, USER_LOCALE: 'es-CO', priority: 8, message,
    });
    if (status !== 201) throw new Error(`${this.username} no pudo recomendar: ${JSON.stringify(body)}`);
    return body.id;
  }

  /** Escribe una reseña. Pública, si no se dice otra cosa. */
  async review(groupId: string, recommendationId: string, response: string, type: 'PRIVATE' | 'PUBLIC' = 'PUBLIC')
  {
    return this.post<Interaction>(`/interaction/${groupId}/create`, {
      response, rating: 4, state: 'SEEN', type, recommendationId, memberId: await this.memberId(groupId),
    });
  }

  /** Las reseñas de una recomendación que esta persona puede ver. */
  async reviews(recommendationId: string)
  {
    const { body } = await this.get<Recommendation>(`/recommendation/${recommendationId}/complete`);
    return (body.interactions ?? []).map(({ response }) => response).sort();
  }

  async leave(groupId: string)
  {
    return this.post(`/group/${groupId}/exitGroup`);
  }

  async ban(groupId: string, person: Person)
  {
    return this.post<Member>(`/group/${groupId}/ban`, { id: await this.memberId(groupId, person) });
  }

  async openChat()
  {
    const chat = new Chat(this.app, this);
    await chat.connect();
    return chat;
  }
}

/** El chat en vivo, tal como lo usa la página. */
export class Chat
{
  readonly received: Message[] = [];
  private readonly socket: Socket;

  constructor(private readonly app: TestApp, private readonly person: Person)
  {
    this.socket = io(app.url, { auth: { token: person.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    this.socket.on('message-from-server', (message: Message) =>
    {
      findLeaks(message, person.id).forEach((leak) => app.leaks.add(`chat → ${leak}`));
      this.received.push(message);
    });
  }

  connect()
  {
    return new Promise<void>((resolve, reject) =>
    {
      this.socket.once('connection-ready', resolve);
      this.socket.once('disconnect', () => reject(new Error('el servidor cortó la conexión')));
    });
  }

  /** Pide entrar a la sala y dice si lo dejaron. */
  async join(recommendationId: string)
  {
    this.socket.emit('join-room', recommendationId);
    return this.until(() => this.app.isInChat(this.socket, recommendationId));
  }

  /** Pide entrar a la sala cuando no lo deben dejar. */
  async isKeptOut(recommendationId: string)
  {
    this.socket.emit('join-room', recommendationId);
    await wait(QUIET);
    return !this.app.isInChat(this.socket, recommendationId);
  }

  write(recommendationId: string, message: unknown)
  {
    this.socket.emit('message-from-client', { recommendationId, message });
  }

  /** Espera a que llegue un mensaje con ese texto. */
  receives(text: string)
  {
    return this.until(() => this.has(text));
  }

  /** Espera un momento y comprueba que ese texto no llegó. */
  async misses(text: string)
  {
    await wait(QUIET);
    return !this.has(text);
  }

  close()
  {
    this.socket.disconnect();
  }

  private has(text: string)
  {
    return this.received.some(({ message }) => message === text);
  }

  private async until(condition: () => boolean)
  {
    for (let i = 0; i < 150 && !condition(); i++) await wait(20);
    return condition();
  }
}

function parse(text: string): unknown
{
  try
  {
    return JSON.parse(text);
  }
  catch
  {
    return text;
  }
}

// Lo único que se puede saber de otra persona. createdAt es el «Usuario desde» de su perfil
const VISIBLE = ['id', 'username', 'imgUrl', 'description', 'createdAt'];
// Lo que no puede salir del servidor ni siquiera hacia su dueño
const SECRET = /password|token$|code|attempts/i;

/** Busca, en toda la respuesta, datos privados de alguien que no es quien pregunta. */
function findLeaks(value: unknown, viewerId?: string, path = ''): string[]
{
  if (Array.isArray(value)) return value.flatMap((item) => findLeaks(item, viewerId, `${path}[]`));
  if (value === null || typeof value !== 'object') return [];
  const isPerson = 'username' in value || 'email' in value;
  const isViewer = 'id' in value && value.id === viewerId;
  return Object.entries(value).flatMap(([key, content]) =>
  {
    const here = path ? `${path}.${key}` : key;
    if (isPerson && !isViewer && !VISIBLE.includes(key)) return [here];
    // El «token» de la raíz es la sesión que se acaba de abrir
    if (isPerson && SECRET.test(key) && here !== 'token') return [here];
    return findLeaks(content, viewerId, here);
  });
}
