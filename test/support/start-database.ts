import { execFileSync } from 'node:child_process';
import { connect } from './connect';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

// Las pruebas arrancan su propio Postgres, vacío y en memoria, y lo borran al terminar.
// Nunca usan la base de datos local ni la de producción.
export default async function startDatabase()
{
  try
  {
    process.env.TEST_DB_CONTAINER = docker(
      'run', '-d', '--rm', '-p', '127.0.0.1::5432',
      '--tmpfs', '/var/lib/postgresql/data:rw,size=500m',
      '-e', 'POSTGRES_PASSWORD=desechable', 'postgres:14.3',
      // Si alguien corta las pruebas a la mitad, se apaga sola a los 15 minutos
      'timeout', '900', 'docker-entrypoint.sh', 'postgres', '-c', 'fsync=off'
    );
  }
  catch (error)
  {
    throw new Error('Las pruebas necesitan Docker encendido para crear su propia base de datos', { cause: error });
  }
  process.env.TEST_DB_PORT = docker('port', process.env.TEST_DB_CONTAINER, '5432/tcp').split('\n')[0].split(':').pop();

  for (let attempt = 1; ; attempt++)
  {
    try
    {
      await (await connect()).destroy();
      return;
    }
    catch (error)
    {
      if (attempt === 150) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}
