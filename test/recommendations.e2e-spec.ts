import { Group } from 'src/group/entities/group.entity';
import { Recommendation } from 'src/recommendation/entities/recommendation.entity';
import { Person, TestApp } from './support/app';

describe('Recomendaciones y reseñas', () =>
{
  let app: TestApp;
  let ana: Person;
  let beto: Person;
  let carla: Person;
  let outsider: Person;
  let group: string;
  let recommendation: string;

  beforeAll(async () =>
  {
    app = await TestApp.start();
    ana = await app.register('ana_cine');
    beto = await app.register('beto_cine');
    carla = await app.register('carla_cine');
    outsider = await app.register('de_fuera');
    group = await ana.createGroup();
    await ana.bring(group, beto, carla);
    recommendation = await beto.recommend(group);
  });
  afterAll(() => app?.stop());

  const stateOf = async (id: string) =>
    (await app.sql<{ state: string }>('SELECT "recommendationState" AS state FROM recommendations WHERE id = $1', [id]))[0].state;

  describe('quién puede abrir una recomendación', () =>
  {
    it('nadie sin iniciar sesión, ni desde fuera del grupo, ni con la invitación sin aceptar', async () =>
    {
      const invited = await app.register('invitada');
      await ana.post(`/group/${group}/invite`, { id: invited.id });
      expect((await app.visitor.get(`/recommendation/${recommendation}/complete`)).status).toBe(401);
      expect((await outsider.get(`/recommendation/${recommendation}/complete`)).status).toBe(403);
      expect((await invited.get(`/recommendation/${recommendation}/complete`)).status).toBe(403);
      expect((await outsider.get(`/recommendation/${group}/${recommendation}/messages`)).status).toBe(403);
      expect((await ana.get('/recommendation/11111111-1111-4111-8111-111111111111/complete')).status).toBe(403);
    });

    it('un miembro la recibe completa', async () =>
    {
      const { status, body } = await carla.get<Recommendation>(`/recommendation/${recommendation}/complete`);
      expect(status).toBe(200);
      expect(body).toMatchObject({
        id: recommendation, priority: 8, recommendationState: 'Active', createdAt: expect.any(String) as string,
        movie: { name: 'Parásitos', idTMDB: 496243, posterUrl: '/poster.jpg' }, user: { id: beto.id, username: 'beto_cine' }, group: { id: group },
      });
      expect(body.group.members?.map(({ user }) => user.username).sort()).toEqual(['ana_cine', 'beto_cine', 'carla_cine', 'invitada']);
    });
  });

  it('una reseña privada solo la leen quien la escribió y quien recomendó', async () =>
  {
    const id = await beto.recommend(group, 'Oldboy');
    await carla.review(group, id, 'Para todos');
    await carla.review(group, id, 'Solo para Beto', 'PRIVATE');
    await ana.review(group, id, 'También solo para Beto', 'PRIVATE');
    expect(await beto.reviews(id)).toEqual(['Para todos', 'Solo para Beto', 'También solo para Beto']);
    expect(await carla.reviews(id)).toEqual(['Para todos', 'Solo para Beto']);
    // Ser admin no da acceso a las privadas
    expect(await ana.reviews(id)).toEqual(['Para todos', 'También solo para Beto']);
  });

  it('las reseñas de cada persona se numeran por separado, según sean públicas o privadas', async () =>
  {
    const id = await beto.recommend(group, 'Paddington 2');
    const numbers = [
      await carla.review(group, id, 'a'), await carla.review(group, id, 'b'), await carla.review(group, id, 'c', 'PRIVATE'), await ana.review(group, id, 'd'),
    ];
    expect(numbers.map(({ body }) => body.number)).toEqual([1, 2, 1, 1]);
  });

  it('nadie edita ni borra la reseña de otra persona, ni siquiera un admin o desde otro grupo', async () =>
  {
    const id = (await carla.review(group, recommendation, 'La de Carla')).body.id;
    const elsewhere = await outsider.createGroup('Otro grupo');
    expect((await beto.post(`/interaction/${group}/delete`, { id })).status).toBe(403);
    expect((await ana.post(`/interaction/${group}/delete`, { id })).status).toBe(403);
    expect((await outsider.post(`/interaction/${elsewhere}/delete`, { id })).status).toBe(403);
    expect((await beto.patch(`/interaction/${group}/${id}`, { response: 'Cambiada' })).status).toBe(403);
    expect(await ana.reviews(recommendation)).toContain('La de Carla');

    expect((await carla.post(`/interaction/${group}/delete`, { id })).status).toBe(201);
    expect(await ana.reviews(recommendation)).not.toContain('La de Carla');
  });

  it('solo quien recomendó o un admin la desactiva y la activa; inactiva no admite reseñas', async () =>
  {
    const id = await beto.recommend(group, 'Titane');
    const review = (await carla.review(group, id, 'Antes')).body.id;
    const toggle = (person: Person) => person.post(`/recommendation/${group}/activate-desactivate`, { id });
    expect((await toggle(carla)).status).toBe(403);
    expect(await stateOf(id)).toBe('Active');
    expect((await toggle(beto)).body).toBe('deactivated');

    expect((await carla.review(group, id, 'Después')).status).toBe(403);
    expect((await carla.patch(`/interaction/${group}/${review}`, { response: 'Cambiada' })).status).toBe(403);
    expect((await carla.post(`/interaction/${group}/delete`, { id: review })).status).toBe(403);
    expect(await carla.reviews(id)).toEqual(['Antes']);

    expect((await toggle(ana)).body).toBe('activated');
    expect(await stateOf(id)).toBe('Active');
  });

  describe('los correos', () =>
  {
    const sentBy = async (action: () => Promise<unknown>) =>
    {
      const before = app.emails.length;
      await action();
      return app.emails.slice(before).map(({ to }) => to).sort();
    };

    it('una recomendación nueva avisa a los demás', async () =>
    {
      const other = await ana.createGroup('Con avisos');
      await ana.bring(other, beto, carla);
      expect(await sentBy(() => ana.recommend(other))).toEqual([beto.email, carla.email]);
    });

    it('una reseña nueva avisa a quien recomendó, si tiene los avisos encendidos', async () =>
    {
      expect(await sentBy(() => carla.review(group, recommendation, 'Con aviso'))).toEqual([beto.email]);
      expect(await sentBy(() => beto.review(group, recommendation, 'La mía'))).toEqual([]);
      await beto.post('/user/activate-desactivate-notifications');
      expect(await sentBy(() => carla.review(group, recommendation, 'Sin aviso'))).toEqual([]);
      await beto.post('/user/activate-desactivate-notifications');
      await app.sql('UPDATE users SET "isEmailVerified" = false WHERE id = $1', [beto.id]);
      expect(await sentBy(() => carla.review(group, recommendation, 'Sin verificar'))).toEqual([]);
    });
  });

  it('una recomendación con mucha actividad no le pide a la base más filas de las que hay', async () =>
  {
    // La que tumbaba la API: 8 miembros, 40 reseñas y 300 mensajes eran 96.000 filas
    const busy = await ana.createGroup('Con mucha actividad');
    await ana.bring(busy, beto, carla);
    await app.sql(`INSERT INTO users (email, username) SELECT 'relleno' || n || '@example.com', 'relleno_' || n FROM generate_series(1, 5) n`);
    await app.sql(`INSERT INTO members (group_id, user_id) SELECT $1, id FROM users WHERE username LIKE 'relleno%'`, [busy]);
    const id = await ana.recommend(busy, 'La más comentada');
    await app.sql(`INSERT INTO interactions (response, type, number, member_id, recommendation_id)
      SELECT 'Reseña ' || n, 'PUBLIC', n, $1, $2 FROM generate_series(1, 40) n`, [await beto.memberId(busy), id]);
    await app.sql(`INSERT INTO messages (message, user_id, recommendation_id) SELECT 'Mensaje ' || n, $1, $2 FROM generate_series(1, 300) n`, [beto.id, id]);

    let body = {} as Recommendation;
    const rows = await app.rowsReadBy(async () =>
    {
      ({ body } = await carla.get<Recommendation>(`/recommendation/${id}/complete`));
    });
    expect(body.interactions).toHaveLength(40);
    expect(body.group.members).toHaveLength(8);
    expect(rows).toBeGreaterThanOrEqual(48);
    expect(rows).toBeLessThan(100);
  });

  it('un grupo con muchas recomendaciones, tampoco', async () =>
  {
    const big = await ana.createGroup('Con muchas películas');
    await ana.bring(big, beto, carla);
    await ana.recommend(big);
    await app.sql(`INSERT INTO recommendations (priority, movie_id, user_id, group_id)
      SELECT 5, (SELECT id FROM movies LIMIT 1), $1, $2 FROM generate_series(1, 99)`, [beto.id, big]);
    let body = {} as Group;
    const rows = await app.rowsReadBy(async () =>
    {
      ({ body } = await carla.get<Group>(`/group/${big}`));
    });
    expect(body.recommendations).toHaveLength(100);
    expect(body.members).toHaveLength(3);
    expect(rows).toBeGreaterThanOrEqual(103);
    expect(rows).toBeLessThan(150);
  });

  it('ninguna respuesta llevó datos privados de otra persona', () =>
  {
    expect([...app.leaks]).toEqual([]);
  });
});
