import { Group } from 'src/group/entities/group.entity';
import { Interaction } from 'src/interaction/entities/interaction.entity';
import { Message } from 'src/recommendation/entities/message.entity';
import { Recommendation } from 'src/recommendation/entities/recommendation.entity';
import { Person, TestApp } from './support/app';

// El recorrido de siempre, de principio a fin y en orden: si algo de esto falla, la página está rota.
describe('Recorrido completo', () =>
{
  let app: TestApp;
  let ana: Person;
  let beto: Person;
  let group: string;
  let recommendation: string;
  let review: string;

  beforeAll(async () =>
  {
    app = await TestApp.start();
  });
  afterAll(() => app?.stop());

  it('la API y su base de datos responden', async () =>
  {
    expect((await app.visitor.get('/health/db')).body).toEqual({ status: 'ok', db: 'ok' });
  });

  it('dos personas se registran', async () =>
  {
    ana = await app.register('ana_cine');
    beto = await app.register('beto_cine');
    expect((await ana.get('/auth/authUser')).body).toMatchObject({ username: 'ana_cine', email: 'ana_cine@example.com' });
  });

  it('una crea un grupo y la otra entra con el enlace', async () =>
  {
    group = await ana.createGroup('Cine de los jueves');
    await ana.bring(group, beto);
    const { body } = await beto.get<Group[]>(`/group/${beto.id}/userGroups`);
    expect(body).toMatchObject([{ id: group, name: 'Cine de los jueves', membersCount: 2 }]);
  });

  it('se recomienda una película con un mensaje y aparece en el grupo', async () =>
  {
    recommendation = await ana.recommend(group, 'Parásitos', 'No lean nada antes de verla');
    const { status, body } = await beto.get<Group>(`/group/${group}`);
    expect(status).toBe(200);
    expect(body.members?.map(({ user }) => user.username).sort()).toEqual(['ana_cine', 'beto_cine']);
    expect(body.recommendations).toMatchObject([{ id: recommendation, priority: 8, movie: { name: 'Parásitos' }, user: { username: 'ana_cine' } }]);
  });

  it('la otra persona escribe una reseña, la edita y se lee editada', async () =>
  {
    review = (await beto.review(group, recommendation, 'Me gustó')).body.id;
    const edit = await beto.patch<Interaction>(`/interaction/${group}/${review}`, { rating: 4.5, response: 'Me gustó mucho', state: 'SEEN', type: 'PUBLIC' });
    expect(edit.status).toBe(200);
    const { body } = await ana.get<Recommendation>(`/recommendation/${recommendation}/complete`);
    expect(body.interactions).toMatchObject([{ id: review, response: 'Me gustó mucho', rating: '4.50', number: 1 }]);
  });

  it('chatean en vivo y queda guardado', async () =>
  {
    const [anaChat, betoChat] = [await ana.openChat(), await beto.openChat()];
    expect(await anaChat.join(recommendation)).toBe(true);
    expect(await betoChat.join(recommendation)).toBe(true);
    betoChat.write(recommendation, '¿La vemos el jueves?');
    expect(await anaChat.receives('¿La vemos el jueves?')).toBe(true);
    expect(await betoChat.receives('¿La vemos el jueves?')).toBe(true);
    anaChat.close();
    betoChat.close();

    const { body } = await ana.get<Message[]>(`/recommendation/${group}/${recommendation}/messages`);
    expect(body.map(({ message, user }) => [user.username, message])).toEqual([
      ['ana_cine', 'No lean nada antes de verla'],
      ['beto_cine', '¿La vemos el jueves?'],
    ]);
  });

  it('borra su reseña, sale del grupo y la otra persona elimina el grupo', async () =>
  {
    expect((await beto.post(`/interaction/${group}/delete`, { id: review })).status).toBe(201);
    expect(await ana.reviews(recommendation)).toEqual([]);
    expect((await beto.leave(group)).status).toBe(201);
    expect((await beto.get<Group[]>(`/group/${beto.id}/userGroups`)).body).toEqual([]);
    expect((await ana.delete(`/group/${group}/deleteGroup`)).status).toBe(200);
    expect(await app.sql('SELECT id FROM groups')).toEqual([]);
  });

  it('ninguna respuesta llevó datos privados de otra persona', () =>
  {
    expect([...app.leaks]).toEqual([]);
  });
});
