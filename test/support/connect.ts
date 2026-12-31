import { DataSource } from 'typeorm';

/** Se conecta al Postgres que arrancaron las pruebas. */
export function connect()
{
  return new DataSource({
    type: 'postgres', host: '127.0.0.1', port: Number(process.env.TEST_DB_PORT), username: 'postgres', password: 'desechable', database: 'postgres',
  }).initialize();
}
