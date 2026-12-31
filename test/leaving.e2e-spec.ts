import { Group } from 'src/group/entities/group.entity';
import { Message } from 'src/recommendation/entities/message.entity';
import { Recommendation } from 'src/recommendation/entities/recommendation.entity';
import { Person, TestApp } from './support/app';

// Al salir de un grupo no se borra nada: ni lo de quien se va, ni lo que otros escribieron en sus recomendaciones.
describe('Salir de un grupo', () =>
{
  let app: TestApp;
  let ana: Person;
  let beto: Person;
  let carla: Person;
  let group: string;
  /** La que recomendó Beto, que es quien se va. */
  let fromBeto: string;
  /** La que recomendó Carla, que se queda. */
  let fromCarla: string;
  let count = 0;

  beforeAll(async () =>
  {
    app = await TestApp.start();
  });
  afterAll(() => app?.stop());

  // Cada prueba empieza con su propio grupo, con algo escrito por todos
  beforeEach(async () =>
  {
    count++;
    ana = await app.register(`ana_cine_${count}`);
    beto = await app.register(`beto_cine_${count}`);
    carla = await app.register(`carla_cine_${count}`);
    group = await ana.createGroup();
    await ana.bring(group, beto, carla);
    await beto.patch(`/group/${group}/changeNickname`, { nickname: 'betin' });
    fromBeto = await beto.recommend(group, 'Parásitos', 'Vean esta');
    fromCarla = await carla.recommend(group, 'Oldboy');
    await beto.review(group, fromBeto, 'Beto sobre la suya');
    await carla.review(group, fromBeto, 'Carla sobre la de Beto');
    await carla.review(group, fromBeto, 'Carla en privado para Beto', 'PRIVATE');
    await beto.review(group, fromCarla, 'Beto sobre la de Carla');
    await beto.review(group, fromCarla, 'Beto en privado para Carla', 'PRIVATE');
    await app.sql('INSERT INTO messages (message, user_id, recommendation_id) VALUES ($1, $2, $3), ($4, $5, $3)',
      ['Ya la vi', carla.id, fromBeto, '¿Y qué tal?', beto.id]);
    expect((await beto.leave(group)).status).toBe(201);
  });

  const open = async (person: Person, id: string) => (await person.get<Recommendation>(`/recommendation/${id}/complete`)).body;
  const authors = async (person: Person, id: string) =>
    Object.fromEntries((await open(person, id)).interactions?.map(({ response, user }) => [response, user.username]) ?? []);
  const comeBack = () => ana.bring(group, beto);

  it('el grupo sigue mostrando lo que recomendó, y ya no sale entre los miembros', async () =>
  {
    const { status, body } = await carla.get<Group>(`/group/${group}`);
    expect(status).toBe(200);
    expect(body.members?.map(({ user }) => user.username).sort()).toEqual([ana.username, carla.username]);
    expect(body.recommendations?.map(({ user, movie }) => [user.username, movie.name]).sort()).toEqual([
      [beto.username, 'Parásitos'], [carla.username, 'Oldboy'],
    ]);
  });

  it('se quedan sus reseñas y mensajes, y también lo que los demás escribieron en lo suyo', async () =>
  {
    expect(await authors(carla, fromBeto)).toEqual({
      'Beto sobre la suya': beto.username, 'Carla sobre la de Beto': carla.username, 'Carla en privado para Beto': carla.username,
    });
    expect(await authors(carla, fromCarla)).toEqual({ 'Beto sobre la de Carla': beto.username, 'Beto en privado para Carla': beto.username });
    // La página marca como editada la que tiene otra fecha de cambio
    expect((await open(carla, fromCarla)).interactions?.filter(({ createdAt, updatedAt }) => createdAt !== updatedAt)).toEqual([]);
    const { body } = await ana.get<Message[]>(`/recommendation/${group}/${fromBeto}/messages`);
    expect(body.map(({ message, user }) => [user.username, message]).sort()).toEqual([
      [beto.username, 'Vean esta'], [beto.username, '¿Y qué tal?'], [carla.username, 'Ya la vi'],
    ]);
  });

  it('las privadas siguen privadas: las lee quien recomendó, si sigue en el grupo, y quien las escribió', async () =>
  {
    expect(await ana.reviews(fromCarla)).toEqual(['Beto sobre la de Carla']);
    expect(await ana.reviews(fromBeto)).toEqual(['Beto sobre la suya', 'Carla sobre la de Beto']);
  });

  it('desde fuera ya no puede leer ni cambiar nada', async () =>
  {
    const [{ id }] = await app.sql<{ id: string }>('SELECT id FROM interactions WHERE response = $1 AND recommendation_id = $2', ['Beto sobre la suya', fromBeto]);
    const answers = [
      await beto.get(`/group/${group}`), await beto.get(`/recommendation/${fromBeto}/complete`), await beto.get(`/recommendation/${group}/${fromBeto}/messages`),
      await beto.patch(`/interaction/${group}/${id}`, { response: 'Cambiada' }), await beto.post(`/interaction/${group}/delete`, { id }),
      await beto.post(`/recommendation/${group}/activate-desactivate`, { id: fromBeto }),
    ];
    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403, 403]);
    const chat = await beto.openChat();
    expect(await chat.isKeptOut(fromBeto)).toBe(true);
    chat.close();
    expect((await beto.get<Group[]>(`/group/${beto.id}/userGroups`)).body).toEqual([]);
  });

  it('si tenía el chat abierto al salir, deja de llegarle', async () =>
  {
    await comeBack();
    const [betoChat, anaChat] = [await beto.openChat(), await ana.openChat()];
    expect(await betoChat.join(fromBeto)).toBe(true);
    expect(await anaChat.join(fromBeto)).toBe(true);
    await beto.leave(group);
    anaChat.write(fromBeto, 'Se fue');
    expect(await anaChat.receives('Se fue')).toBe(true);
    betoChat.write(fromBeto, 'Todavía no');
    expect(await anaChat.misses('Todavía no')).toBe(true);
    expect(betoChat.received).toEqual([]);
    betoChat.close();
    anaChat.close();
  });

  it('lo que recomendó solo lo activa o desactiva un admin', async () =>
  {
    const toggle = (person: Person) => person.post(`/recommendation/${group}/activate-desactivate`, { id: fromBeto });
    expect((await toggle(carla)).status).toBe(403);
    expect((await toggle(ana)).body).toBe('deactivated');
    expect((await toggle(ana)).body).toBe('activated');
  });

  it('en lo que recomendó, las reseñas nuevas solo pueden ser públicas, porque nadie más leería las privadas', async () =>
  {
    const before = app.emails.length;
    const hidden = await carla.review(group, fromBeto, 'Otra en privado', 'PRIVATE');
    expect(hidden.status).toBe(403);
    expect((await carla.review(group, fromBeto, 'Otra para todos')).status).toBe(201);
    expect(await ana.reviews(fromBeto)).toEqual(['Beto sobre la suya', 'Carla sobre la de Beto', 'Otra para todos']);

    const [{ id: published }] = await app.sql<{ id: string }>('SELECT id FROM interactions WHERE response = $1 AND recommendation_id = $2', ['Otra para todos', fromBeto]);
    expect((await carla.patch(`/interaction/${group}/${published}`, { type: 'PRIVATE' })).status).toBe(403);

    // La que ya era privada se puede corregir sin hacerla pública, o publicarla
    const [{ id }] = await app.sql<{ id: string }>('SELECT id FROM interactions WHERE response = $1 AND recommendation_id = $2', ['Carla en privado para Beto', fromBeto]);
    expect((await carla.patch(`/interaction/${group}/${id}`, { response: 'Corregida', type: 'PRIVATE' })).status).toBe(200);
    expect(await ana.reviews(fromBeto)).not.toContain('Corregida');
    expect((await carla.patch(`/interaction/${group}/${id}`, { type: 'PUBLIC' })).status).toBe(200);
    expect(await ana.reviews(fromBeto)).toContain('Corregida');
    expect(app.emails.slice(before)).toEqual([]);
  });

  it('no le llegan más correos del grupo', async () =>
  {
    const before = app.emails.length;
    const id = await ana.recommend(group, 'Titane');
    await carla.review(group, id, 'Reseña nueva');
    expect(app.emails.slice(before).map(({ to }) => to)).toEqual([carla.email, ana.email]);
  });

  it('si regresa, recupera lo suyo y lo puede editar y borrar', async () =>
  {
    await comeBack();
    const { interactions } = await open(beto, fromCarla);
    expect(interactions?.map(({ response, user }) => [response, user.id]).sort()).toEqual([
      ['Beto en privado para Carla', beto.id], ['Beto sobre la de Carla', beto.id],
    ]);
    // Como quien recomendó, vuelve a leer lo que le escribieron en privado
    expect(await beto.reviews(fromBeto)).toEqual(['Beto sobre la suya', 'Carla en privado para Beto', 'Carla sobre la de Beto']);

    const [own, secret] = ['Beto sobre la de Carla', 'Beto en privado para Carla'].map((text) => interactions!.find(({ response }) => response === text)!.id);
    expect((await beto.patch(`/interaction/${group}/${own}`, { response: 'La volví a ver' })).status).toBe(200);
    expect((await beto.post(`/interaction/${group}/delete`, { id: secret })).status).toBe(201);
    expect(await carla.reviews(fromCarla)).toEqual(['La volví a ver']);
    expect((await carla.patch(`/interaction/${group}/${own}`, { response: 'No es mía' })).status).toBe(403);

    // La numeración sigue donde iba, y otra vez puede activar y desactivar la suya
    expect((await beto.review(group, fromCarla, 'Tercera vuelta')).body.number).toBe(2);
    expect((await beto.post(`/recommendation/${group}/activate-desactivate`, { id: fromBeto })).body).toBe('deactivated');
  });

  it('puede irse y volver varias veces sin perder nada', async () =>
  {
    for (let i = 0; i < 3; i++)
    {
      await comeBack();
      expect((await beto.review(group, fromCarla, `Vuelta ${i + 1}`)).body.number).toBe(i + 2);
      expect((await beto.leave(group)).status).toBe(201);
    }
    expect(Object.keys(await authors(carla, fromCarla)).sort()).toEqual(['Beto en privado para Carla', 'Beto sobre la de Carla', 'Vuelta 1', 'Vuelta 2', 'Vuelta 3']);
  });

  it('si lo vuelven a invitar y dice que no, tampoco se borra nada', async () =>
  {
    await comeBack();
    await beto.review(group, fromCarla, 'Otra vez aquí');
    await ana.post(`/group/${group}/changeMemberRole`, { id: await beto.memberId(group), role: 'Invited' });
    expect((await beto.post(`/group/${group}/deleteMember`)).status).toBe(201);
    expect(await beto.memberId(group)).toBeUndefined();
    expect(await carla.reviews(fromCarla)).toEqual(['Beto en privado para Carla', 'Beto sobre la de Carla', 'Otra vez aquí']);

    await ana.post(`/group/${group}/invite`, { id: beto.id });
    expect((await beto.post(`/group/${group}/deleteMember`)).status).toBe(201);
    expect(await carla.reviews(fromCarla)).toHaveLength(3);
  });

  it('si la salida falla a la mitad, todo queda como estaba', async () =>
  {
    await comeBack();
    // Una regla que solo existe en esta prueba hace fallar el último paso
    await app.sql(`CREATE FUNCTION impedir() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'prueba'; END $$ LANGUAGE plpgsql`);
    await app.sql('CREATE TRIGGER impedir BEFORE DELETE ON members FOR EACH ROW EXECUTE FUNCTION impedir()');
    await beto.review(group, fromCarla, 'Antes del fallo');
    expect((await beto.leave(group)).status).toBe(500);
    await app.sql('DROP TRIGGER impedir ON members');
    await app.sql('DROP FUNCTION impedir');
    expect(await beto.reviews(fromCarla)).toContain('Antes del fallo');
    expect(await beto.memberId(group)).toEqual(expect.any(String));
    expect((await beto.leave(group)).status).toBe(201);
  });

  it('eliminar el grupo sí borra todo lo que tenía, también lo de quien ya se había ido', async () =>
  {
    expect((await ana.delete(`/group/${group}/deleteGroup`)).status).toBe(200);
    const left = await app.sql(`SELECT 1 FROM recommendations WHERE group_id = $1 UNION ALL
      SELECT 1 FROM interactions WHERE recommendation_id = ANY($2) UNION ALL SELECT 1 FROM messages WHERE recommendation_id = ANY($2)`, [group, [fromBeto, fromCarla]]);
    expect(left).toEqual([]);
  });

  it('las reseñas que se guardaron sin autor, antes de este cambio, funcionan igual', async () =>
  {
    await comeBack();
    await beto.review(group, fromCarla, 'De antes');
    await app.sql('UPDATE interactions SET user_id = NULL WHERE member_id IS NOT NULL');
    expect(await authors(carla, fromCarla)).toMatchObject({ 'De antes': beto.username });
    const id = (await open(beto, fromCarla)).interactions!.find(({ response }) => response === 'De antes')!.id;
    expect((await carla.post(`/interaction/${group}/delete`, { id })).status).toBe(403);
    expect((await beto.patch(`/interaction/${group}/${id}`, { response: 'De antes, corregida' })).status).toBe(200);
    expect((await beto.review(group, fromCarla, 'Otra más')).body.number).toBe(3);
    await beto.leave(group);
    expect(await authors(carla, fromCarla)).toMatchObject({ 'De antes, corregida': beto.username, 'Otra más': beto.username });
  });

  it('ninguna respuesta llevó datos privados de otra persona', () =>
  {
    expect([...app.leaks]).toEqual([]);
  });
});
