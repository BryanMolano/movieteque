import { User } from 'src/user/entities/user.entity';
import { PASSWORD, Person, TestApp } from './support/app';

describe('Cuenta', () =>
{
  let app: TestApp;
  let ana: Person;
  let beto: Person;

  beforeAll(async () =>
  {
    app = await TestApp.start();
    ana = await app.register('ana_cine');
    beto = await app.register('beto_cine');
  });
  afterEach(() => jest.useRealTimers());
  afterAll(() => app?.stop());

  /** Adelanta el reloj de la API. */
  const passMinutes = (minutes: number) => jest.useFakeTimers({
    now: Date.now() + minutes * 60_000,
    doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'setInterval', 'setTimeout', 'clearImmediate', 'clearInterval', 'clearTimeout'],
  });
  const canSignIn = async (person: Person, password: string) =>
    (await app.visitor.post('/auth/login', { email: person.email, password })).status === 201;

  describe('lo que se ve de cada persona', () =>
  {
    it('de los demás, solo su nombre, su foto y su descripción; en su perfil, también desde cuándo está', async () =>
    {
      await beto.patch('/user', { username: 'beto_cine', description: 'Veo de todo' });
      const publicData = { id: beto.id, username: 'beto_cine', imgUrl: null, description: 'Veo de todo' };
      expect((await ana.get('/user/beto/search')).body).toEqual([publicData]);
      expect((await ana.get('/user/beto_cine/user')).body).toEqual(publicData);
      expect((await ana.get(`/user/${beto.id}`)).body).toEqual({ ...publicData, createdAt: expect.any(String) as string });
    });

    it('de mi cuenta sigo viendo mi correo y mis avisos', async () =>
    {
      expect((await ana.get('/auth/authUser')).body).toEqual({
        id: ana.id, username: 'ana_cine', email: 'ana_cine@example.com', imgUrl: null, description: null, isEmailVerified: true,
        isNotificationEnable: true, createdAt: expect.any(String) as string, updatedAt: expect.any(String) as string,
      });
    });

    it('la contraseña cifrada no sale al registrarse, al entrar ni al cambiarla', async () =>
    {
      const answers = [
        await app.visitor.post<User>('/auth/register', { username: 'carla_cine', email: 'carla@example.com', password: PASSWORD }),
        await app.visitor.post<User>('/auth/login', { email: 'carla@example.com', password: PASSWORD }),
        await ana.patch<User>('/user', { username: 'ana_cine', oldPassword: PASSWORD, newPassword: 'Prueba456' }),
      ];
      for (const { status, body } of answers)
      {
        expect(status).toBeLessThan(300);
        expect(body.id).toEqual(expect.any(String));
        expect(body).not.toHaveProperty('password');
      }
      expect(await canSignIn(ana, 'Prueba456')).toBe(true);
      expect(await canSignIn(ana, PASSWORD)).toBe(false);
    });

    it('para cambiar la contraseña hay que saber la actual', async () =>
    {
      const { status, body } = await ana.patch('/user', { username: 'ana_cine', oldPassword: 'Equivocada1', newPassword: 'Prueba789' });
      expect([status, body.message]).toEqual([400, 'the old password is not correct']);
      expect(await canSignIn(ana, 'Prueba789')).toBe(false);
    });

    it('los avisos por correo se apagan y se vuelven a encender', async () =>
    {
      const enabled = async () => (await ana.get<User>('/auth/authUser')).body.isNotificationEnable;
      await ana.post('/user/activate-desactivate-notifications');
      expect(await enabled()).toBe(false);
      await ana.post('/user/activate-desactivate-notifications');
      expect(await enabled()).toBe(true);
    });
  });

  describe('recuperar la contraseña', () =>
  {
    let person: Person;
    const askForCode = async () =>
    {
      expect((await app.visitor.post('/auth/forgot-password', { email: person.email })).status).toBe(201);
      return app.lastCode(person.email);
    };
    const reset = (resetToken: string, newPassword = 'Nueva1234') => app.visitor.post('/auth/reset-password', { email: person.email, resetToken, newPassword });
    const wrong = (code: string) => String((Number(code) - 99_999) % 900_000 + 100_000);
    let count = 0;

    beforeEach(async () =>
    {
      person = await app.register(`olvida_${++count}`);
    });

    it('con el código del correo se pone una nueva, y el código no sirve otra vez', async () =>
    {
      const code = await askForCode();
      expect((await reset(code)).status).toBe(201);
      expect(await canSignIn(person, 'Nueva1234')).toBe(true);
      expect((await reset(code, 'Otra12345')).status).toBe(400);
      expect(await canSignIn(person, 'Otra12345')).toBe(false);
    });

    it('un código equivocado se rechaza, y el bueno sigue sirviendo', async () =>
    {
      const code = await askForCode();
      const { status, body } = await reset(wrong(code));
      expect([status, body.message]).toEqual([400, 'the recuperation token is incorrect']);
      expect((await reset(code)).status).toBe(201);
    });

    it('el código sirve a los 14 minutos y vence a los 15', async () =>
    {
      const code = await askForCode();
      passMinutes(14);
      expect((await reset(code)).status).toBe(201);
      jest.useRealTimers();

      const lateCode = await askForCode();
      passMinutes(15);
      const { status, body } = await reset(lateCode, 'Tarde1234');
      expect(status).toBe(400);
      // La página pone el error debajo del código si el mensaje habla del «token»
      expect(body.message).toContain('token');
      jest.useRealTimers();
      expect(await canSignIn(person, 'Tarde1234')).toBe(false);
    });

    it('después de 5 intentos fallidos el código deja de servir, aunque lleguen todos a la vez', async () =>
    {
      const code = await askForCode();
      const attempts = await Promise.all(Array.from({ length: 12 }, () => reset(wrong(code))));
      const messages = attempts.map(({ body }) => body.message);
      expect(messages.filter((message) => message === 'the recuperation token is incorrect')).toHaveLength(5);
      expect((await reset(code)).status).toBe(400);
      expect(await canSignIn(person, 'Nueva1234')).toBe(false);
    });

    it('pedir otro código anula el anterior y permite empezar de nuevo', async () =>
    {
      const first = await askForCode();
      for (let i = 0; i < 5; i++) await reset(wrong(first));
      const second = await askForCode();
      if (first !== second) expect((await reset(first)).status).toBe(400);
      expect((await reset(second)).status).toBe(201);
    });
  });

  describe('verificar el correo', () =>
  {
    let person: Person;
    const askForCode = async () =>
    {
      expect((await person.post('/user/verify-email')).status).toBe(201);
      return app.lastCode(person.email);
    };
    const verify = (verificationCode: string) => person.post('/user/verify-email-code', { verificationCode });
    const isVerified = async () => (await person.get<User>('/auth/authUser')).body.isEmailVerified;
    let count = 0;

    beforeEach(async () =>
    {
      person = await app.register(`verifica_${++count}`);
      await app.sql('UPDATE users SET "isEmailVerified" = false WHERE id = $1', [person.id]);
    });

    it('con el código del correo queda verificado', async () =>
    {
      const code = await askForCode();
      expect(await isVerified()).toBe(false);
      expect((await verify(code)).status).toBe(201);
      expect(await isVerified()).toBe(true);
      expect((await verify(code)).status).toBe(400);
    });

    it('el código vence a los 15 minutos', async () =>
    {
      const code = await askForCode();
      passMinutes(15);
      const { status, body } = await verify(code);
      expect(status).toBe(400);
      expect(body.message).toContain('code');
      expect(await isVerified()).toBe(false);
    });

    it('después de 5 intentos fallidos el código deja de servir', async () =>
    {
      const code = await askForCode();
      for (let i = 0; i < 5; i++) expect((await verify('000000')).body.message).toBe('the verification code is incorrect');
      expect((await verify(code)).status).toBe(400);
      expect(await isVerified()).toBe(false);
    });
  });

  it('nadie puede ponerse la dirección de la foto de otra persona para luego borrarla', async () =>
  {
    const photo = 'https://fotos.example/profiles/de-beto.webp';
    await app.sql('UPDATE users SET "imgUrl" = $1 WHERE id = $2', [photo, beto.id]);
    expect((await ana.patch('/user', { username: 'ana_cine', imgUrl: photo })).status).toBe(400);

    // Con una foto subida de verdad sí se reemplaza la propia, y se borra solo la anterior
    const form = () =>
    {
      const data = new FormData();
      data.append('username', 'ana_cine');
      data.append('image', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])], { type: 'image/jpeg' }), 'foto.jpg');
      return data;
    };
    expect((await ana.patch('/user', form())).status).toBe(200);
    const mine = (await ana.get<User>('/auth/authUser')).body.imgUrl;
    expect((await ana.patch('/user', form())).status).toBe(200);
    expect(app.deletedPhotos).toEqual([new URL(mine).pathname.substring(1)]);
  });

  it('ninguna respuesta llevó datos privados de otra persona', () =>
  {
    expect([...app.leaks]).toEqual([]);
  });
});
