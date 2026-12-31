import { Message } from 'src/recommendation/entities/message.entity';
import { Chat, Person, TestApp } from './support/app';

describe('Chat en vivo', () =>
{
  let app: TestApp;
  let ana: Person;
  let beto: Person;
  let outsider: Person;
  let group: string;
  let recommendation: string;
  let open: Chat[];

  beforeAll(async () =>
  {
    app = await TestApp.start();
    ana = await app.register('ana_cine');
    beto = await app.register('beto_cine');
    outsider = await app.register('de_fuera');
    group = await ana.createGroup();
    await ana.bring(group, beto);
  });
  beforeEach(async () =>
  {
    open = [];
    recommendation = await ana.recommend(group);
  });
  afterEach(() => open.forEach((chat) => chat.close()));
  afterAll(() => app?.stop());

  const chatOf = async (person: Person) =>
  {
    const chat = await person.openChat();
    open.push(chat);
    return chat;
  };
  const saved = async (id = recommendation) =>
    (await app.sql<{ message: string }>('SELECT message FROM messages WHERE recommendation_id = $1 ORDER BY "createdAt"', [id])).map(({ message }) => message);

  it('los miembros se leen al instante, y del autor solo sale lo público', async () =>
  {
    const [anaChat, betoChat] = [await chatOf(ana), await chatOf(beto)];
    expect(await anaChat.join(recommendation)).toBe(true);
    expect(await betoChat.join(recommendation)).toBe(true);
    betoChat.write(recommendation, '  Hola,\n¿ya la vieron?  ');
    expect(await anaChat.receives('  Hola,\n¿ya la vieron?  ')).toBe(true);
    expect(anaChat.received).toEqual([{
      id: expect.any(String) as string, createdAt: expect.any(String) as string, message: '  Hola,\n¿ya la vieron?  ',
      user: { id: beto.id, username: 'beto_cine', imgUrl: null, description: null }, recommendation: { id: recommendation },
    }]);
    const { body } = await ana.get<Message[]>(`/recommendation/${group}/${recommendation}/messages`);
    expect(body).toMatchObject([{ message: '  Hola,\n¿ya la vieron?  ', user: { username: 'beto_cine' } }]);
  });

  it('desde fuera del grupo no se puede leer', async () =>
  {
    const [anaChat, spy] = [await chatOf(ana), await chatOf(outsider)];
    await anaChat.join(recommendation);
    expect(await spy.isKeptOut(recommendation)).toBe(true);
    anaChat.write(recommendation, 'Entre nosotros');
    expect(await anaChat.receives('Entre nosotros')).toBe(true);
    expect(await spy.misses('Entre nosotros')).toBe(true);
  });

  it('desde fuera del grupo no se puede escribir', async () =>
  {
    const [anaChat, spy] = [await chatOf(ana), await chatOf(outsider)];
    await anaChat.join(recommendation);
    spy.write(recommendation, 'Me colé');
    expect(await anaChat.misses('Me colé')).toBe(true);
    expect(await saved()).toEqual([]);
  });

  it('con la invitación sin aceptar, tampoco', async () =>
  {
    const invited = await app.register('invitada');
    await ana.post(`/group/${group}/invite`, { id: invited.id });
    const [anaChat, spy] = [await chatOf(ana), await chatOf(invited)];
    await anaChat.join(recommendation);
    expect(await spy.isKeptOut(recommendation)).toBe(true);
    spy.write(recommendation, 'Todavía no acepté');
    expect(await anaChat.misses('Todavía no acepté')).toBe(true);
  });

  it('un mensaje vacío, o que no es un texto, se rechaza', async () =>
  {
    const anaChat = await chatOf(ana);
    await anaChat.join(recommendation);
    for (const message of ['', '   ', '\n\n', null, undefined, 7, { texto: 'raro' }]) anaChat.write(recommendation, message);
    anaChat.write('esto-no-es-un-id', 'Sin sala');
    expect(await anaChat.isKeptOut('esto-no-es-un-id')).toBe(true);
    // El chat sigue funcionando después de todo eso
    anaChat.write(recommendation, 'Ahora sí');
    expect(await anaChat.receives('Ahora sí')).toBe(true);
    expect(await saved()).toEqual(['Ahora sí']);
  });

  it('a quien banean con el chat abierto deja de llegarle y ya no puede escribir', async () =>
  {
    const [anaChat, betoChat] = [await chatOf(ana), await chatOf(beto)];
    await anaChat.join(recommendation);
    await betoChat.join(recommendation);
    await ana.ban(group, beto);
    anaChat.write(recommendation, 'Ya no lo lee');
    expect(await anaChat.receives('Ya no lo lee')).toBe(true);
    betoChat.write(recommendation, 'Sigo aquí');
    expect(await anaChat.misses('Sigo aquí')).toBe(true);
    expect(betoChat.received).toEqual([]);
    expect(await saved()).toEqual(['Ya no lo lee']);

    const again = await chatOf(beto);
    expect(await again.isKeptOut(recommendation)).toBe(true);
    await ana.ban(group, beto);
    expect(await again.join(recommendation)).toBe(true);
  });

  it('una recomendación inactiva conserva su chat abierto', async () =>
  {
    await ana.post(`/recommendation/${group}/activate-desactivate`, { id: recommendation });
    const anaChat = await chatOf(ana);
    expect(await anaChat.join(recommendation)).toBe(true);
    anaChat.write(recommendation, 'Al final no la vimos');
    expect(await anaChat.receives('Al final no la vimos')).toBe(true);
  });

  it('sin una sesión válida el servidor corta la conexión', async () =>
  {
    const fake = new Chat(app, new Person(app, ana.id, ana.username, ana.email, 'inventado'));
    await expect(fake.connect()).rejects.toThrow('cortó la conexión');
  });

  it('ningún mensaje ni respuesta llevó datos privados de otra persona', () =>
  {
    expect([...app.leaks]).toEqual([]);
  });
});
