import { Group } from 'src/group/entities/group.entity';
import { Member } from 'src/member/entities/member.entity';
import { Person, TestApp } from './support/app';

describe('Grupos', () =>
{
  let app: TestApp;
  let ana: Person;
  let beto: Person;
  let carla: Person;
  let outsider: Person;

  beforeAll(async () =>
  {
    app = await TestApp.start();
    ana = await app.register('ana_cine');
    beto = await app.register('beto_cine');
    carla = await app.register('carla_cine');
    outsider = await app.register('de_fuera');
  });
  afterAll(() => app?.stop());

  const groupsOf = async (person: Person, viewer: Person) =>
    (await viewer.get<Group[]>(`/group/${person.id}/userGroups`)).body.map(({ name }) => name).sort();
  const invitationsOf = async (person: Person, viewer: Person) =>
    (await viewer.get<Group[]>(`/group/${person.id}/userInvitedGroups`)).body.map(({ name }) => name).sort();

  describe('quién puede leer un grupo y entrar', () =>
  {
    let privateGroup: string;
    let publicGroup: string;

    beforeAll(async () =>
    {
      privateGroup = await ana.createGroup('El privado');
      publicGroup = await ana.createGroup('El público', 'PUBLIC');
      await ana.bring(privateGroup, beto);
    });

    it('sin iniciar sesión no se ve nada', async () =>
    {
      for (const path of [`/group/${privateGroup}`, `/group/${privateGroup}/members`, `/group/${ana.id}/userGroups`, `/user/${ana.id}`, '/user/ana/search'])
        expect((await app.visitor.get(path)).status).toBe(401);
    });

    it('un grupo solo lo leen sus miembros, y sale completo', async () =>
    {
      await ana.recommend(privateGroup);
      for (const path of [`/group/${privateGroup}`, `/group/${privateGroup}/members`])
      {
        expect((await outsider.get(path)).status).toBe(403);
        expect((await beto.get(path)).status).toBe(200);
      }
      const { body } = await beto.get<Group>(`/group/${privateGroup}`);
      expect(body).toMatchObject({ id: privateGroup, name: 'El privado', type: 'PRIVATE', imgUrl: null, created_at: expect.any(String) as string });
      expect(body.members).toHaveLength(2);
      expect(body.members).toContainEqual({
        id: await beto.memberId(privateGroup), entryDate: expect.any(String) as string, nickname: null, role: 'User', isBanned: false,
        user: { id: beto.id, username: 'beto_cine', imgUrl: null, description: null },
      });
      expect(body.recommendations).toMatchObject([{
        priority: 8, recommendationState: 'Active', movie: { name: 'Parásitos', posterUrl: '/poster.jpg', idTMDB: 496243 }, user: { id: ana.id },
      }]);
    });

    it('un grupo que no existe se responde igual que uno ajeno', async () =>
    {
      expect((await ana.get('/group/11111111-1111-4111-8111-111111111111')).status).toBe(403);
    });

    it('a un grupo privado no se entra por la puerta de los públicos', async () =>
    {
      expect((await outsider.post(`/group/${privateGroup}/joinPublicGroup`)).status).toBe(403);
      expect(await outsider.memberId(privateGroup)).toBeUndefined();
      expect((await carla.post(`/group/${publicGroup}/joinPublicGroup`)).status).toBe(201);
      expect((await carla.get(`/group/${publicGroup}`)).status).toBe(200);
    });

    it('de otra persona solo se ven los grupos en común y los públicos', async () =>
    {
      expect(await groupsOf(ana, ana)).toEqual(['El privado', 'El público']);
      expect(await groupsOf(ana, beto)).toEqual(['El privado']);
      expect(await groupsOf(ana, carla)).toEqual(['El público']);
      expect(await groupsOf(ana, outsider)).toEqual([]);
      const { body } = await outsider.get<Group[]>(`/group/${ana.id}/get-public-groups`);
      expect(body.map(({ name }) => name)).toEqual(['El público']);
      expect(body[0].members?.some(({ user }) => user.id === carla.id)).toBe(true);
    });

    it('la ventana de invitar sabe quién ya está y quién ya fue invitado', async () =>
    {
      const dora = await app.register('dora_cine');
      expect(await groupsOf(dora, ana)).toEqual([]);
      expect(await invitationsOf(dora, ana)).toEqual([]);

      expect((await ana.post(`/group/${privateGroup}/invite`, { id: dora.id })).status).toBe(201);
      expect(await invitationsOf(dora, ana)).toEqual(['El privado']);
      expect(await invitationsOf(dora, dora)).toEqual(['El privado']);
      expect(await invitationsOf(dora, outsider)).toEqual([]);

      // Mientras no acepte, no es parte del grupo
      expect((await dora.get(`/group/${privateGroup}`)).status).toBe(403);
      expect((await dora.get(`/group/${privateGroup}/members`)).status).toBe(403);
      expect(await groupsOf(ana, dora)).toEqual([]);

      expect((await dora.post(`/group/${privateGroup}/acceptInvitation`)).status).toBe(201);
      expect((await dora.get(`/group/${privateGroup}`)).status).toBe(200);
      expect(await groupsOf(dora, ana)).toEqual(['El privado']);
      expect(await invitationsOf(dora, ana)).toEqual([]);
    });

    it('una invitación se puede rechazar', async () =>
    {
      expect((await ana.post(`/group/${privateGroup}/invite`, { id: carla.id })).status).toBe(201);
      expect((await carla.post(`/group/${privateGroup}/deleteMember`)).status).toBe(201);
      expect(await carla.memberId(privateGroup)).toBeUndefined();
    });
  });

  describe('la foto del grupo', () =>
  {
    const photo = 'https://fotos.example/profiles/de-beto.webp';
    const withPhoto = (name: string) =>
    {
      const data = new FormData();
      data.append('name', name);
      data.append('type', 'PRIVATE');
      data.append('image', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])], { type: 'image/jpeg' }), 'foto.jpg');
      return data;
    };

    it('nadie puede borrar la foto de otra persona poniéndola en su grupo', async () =>
    {
      const before = app.deletedPhotos.length;
      expect((await outsider.post('/group', { name: 'Trampa', type: 'PRIVATE', imgUrl: photo })).status).toBe(400);
      const group = await outsider.createGroup('Trampa');
      expect((await outsider.patch(`/group/${group}`, { name: 'Trampa', imgUrl: photo })).status).toBe(400);
      expect((await outsider.delete(`/group/${group}/deleteGroup`)).status).toBe(200);
      expect(app.deletedPhotos.slice(before)).toEqual([]);
    });

    it('la propia se sube, se cambia y se borra con el grupo', async () =>
    {
      const before = app.deletedPhotos.length;
      const { status, body: group } = await ana.post<Group>('/group', withPhoto('Con foto'));
      expect(status).toBe(201);
      const imageOf = async () => (await ana.get<Group>(`/group/${group.id}`)).body.imgUrl;
      const first = await imageOf();
      expect(first).toContain('/profiles/');

      expect((await ana.patch(`/group/${group.id}`, { name: 'Otro nombre' })).status).toBe(200);
      expect(await imageOf()).toBe(first);
      expect((await ana.patch(`/group/${group.id}`, withPhoto('Otra foto'))).status).toBe(200);
      const second = await imageOf();
      expect(second).not.toBe(first);
      expect((await ana.delete(`/group/${group.id}/deleteGroup`)).status).toBe(200);
      expect(app.deletedPhotos.slice(before)).toEqual([first, second].map((url) => new URL(url).pathname.substring(1)));
    });
  });

  describe('una persona baneada', () =>
  {
    let group: string;
    let recommendation: string;
    let review: string;

    beforeAll(async () =>
    {
      group = await ana.createGroup('Con normas', 'PUBLIC');
      await ana.bring(group, beto, carla);
      recommendation = await beto.recommend(group);
      review = (await beto.review(group, recommendation, 'Antes del baneo')).body.id;
      expect((await ana.ban(group, beto)).body).toMatchObject({ isBanned: true });
    });

    it('no puede hacer nada en el grupo', async () =>
    {
      const memberId = await beto.memberId(group);
      const jwt = (await ana.get<string>(`/group/${group}/invitation-link`)).body;
      const answers = {
        'ver el grupo': await beto.get(`/group/${group}`),
        'ver los miembros': await beto.get(`/group/${group}/members`),
        'ver una recomendación': await beto.get(`/recommendation/${recommendation}/complete`),
        'leer el chat': await beto.get(`/recommendation/${group}/${recommendation}/messages`),
        'recomendar': await beto.post(`/recommendation/${group}`, { movieId: 1, movieName: 'Otra', USER_LOCALE: 'es-CO', priority: 1 }),
        'desactivar la suya': await beto.post(`/recommendation/${group}/activate-desactivate`, { id: recommendation }),
        'reseñar': await beto.post(`/interaction/${group}/create`, { response: 'Otra', state: 'SEEN', type: 'PUBLIC', recommendationId: recommendation, memberId }),
        'editar su reseña': await beto.patch(`/interaction/${group}/${review}`, { response: 'Cambiada' }),
        'borrar su reseña': await beto.post(`/interaction/${group}/delete`, { id: review }),
        'pedir el enlace': await beto.get(`/group/${group}/invitation-link`),
        'invitar': await beto.post(`/group/${group}/invite`, { id: outsider.id }),
        'cambiar su apodo': await beto.patch(`/group/${group}/changeNickname`, { nickname: 'otro' }),
        'salir': await beto.leave(group),
      };
      expect(Object.entries(answers).filter(([, { status }]) => status !== 403).map(([action, { status }]) => `${action}: ${status}`)).toEqual([]);

      // Tampoco puede volver a entrar para quitarse el baneo
      expect((await beto.post('/group/joinbylink', { jwt })).status).toBe(400);
      expect((await beto.post(`/group/${group}/joinPublicGroup`)).status).toBe(400);
      expect(await app.sql('SELECT "isBanned" FROM members WHERE id = $1', [memberId])).toEqual([{ isBanned: true }]);
      expect(await carla.reviews(recommendation)).toEqual(['Antes del baneo']);
    });

    it('recupera todo cuando le quitan el baneo', async () =>
    {
      expect((await ana.ban(group, beto)).body).toMatchObject({ isBanned: false });
      expect((await beto.get(`/group/${group}`)).status).toBe(200);
      expect(await beto.reviews(recommendation)).toEqual(['Antes del baneo']);
      expect((await beto.patch(`/interaction/${group}/${review}`, { response: 'De vuelta' })).status).toBe(200);
    });

    it('un invitado baneado tampoco puede aceptar ni rechazar la invitación', async () =>
    {
      const eva = await app.register('eva_cine');
      await ana.post(`/group/${group}/invite`, { id: eva.id });
      await ana.ban(group, eva);
      expect((await eva.post(`/group/${group}/acceptInvitation`)).status).toBe(403);
      expect((await eva.post(`/group/${group}/deleteMember`)).status).toBe(403);
      expect(await eva.memberId(group)).toEqual(expect.any(String));
    });
  });

  it('solo un admin cambia roles, banea, edita y elimina', async () =>
  {
    const group = await ana.createGroup('Roles');
    await ana.bring(group, beto, carla);
    const id = await carla.memberId(group);
    expect((await beto.post(`/group/${group}/changeMemberRole`, { id, role: 'Admin' })).status).toBe(403);
    expect((await beto.post(`/group/${group}/ban`, { id })).status).toBe(403);
    expect((await beto.patch(`/group/${group}`, { name: 'Mío' })).status).toBe(403);
    expect((await beto.delete(`/group/${group}/deleteGroup`)).status).toBe(403);
    expect((await ana.post<Member>(`/group/${group}/changeMemberRole`, { id, role: 'Admin' })).body).toMatchObject({ role: 'Admin' });
    expect((await carla.patch<Group>(`/group/${group}`, { name: 'De carla' })).body).toMatchObject({ name: 'De carla' });
    expect((await beto.patch<Member>(`/group/${group}/changeNickname`, { nickname: 'betin' })).body).toMatchObject({ nickname: 'betin' });
  });

  it('ninguna respuesta llevó datos privados de otra persona', () =>
  {
    expect([...app.leaks]).toEqual([]);
  });
});
