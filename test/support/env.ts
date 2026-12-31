// Corre antes que cada archivo de pruebas. Reemplaza todo lo que la API leería del .env,
// para que una prueba nunca pueda tocar la base, los correos ni las fotos de verdad.
if (!process.env.TEST_DB_PORT) throw new Error('Estas pruebas traen su propia base de datos: córrelas con "npm run test:e2e"');

Object.assign(process.env, {
  STAGE: 'dev',
  DB_HOST: '127.0.0.1',
  DB_PORT: process.env.TEST_DB_PORT,
  DB_NAME: `prueba_${process.env.JEST_WORKER_ID}_${Date.now()}`,
  DB_USERNAME: 'postgres',
  DB_PASSWORD: 'desechable',
  DB_SSL: 'false',
  JWT_SECRET: 'solo-para-pruebas',
  FRONTEND_URL: 'http://localhost:5173',
  CORS_ORIGINS: '',
  TMDB_TOKEN: 'ninguno',
  AWS_REGION: 'us-east-1',
  AWS_S3_BUCKET_NAME: 'ninguno',
  AWS_ACCESS_KEY_ID: 'ninguno',
  AWS_SECRET_ACCESS_KEY: 'ninguno',
  AWS_ACCESS_KEY_ID_SES: 'ninguno',
  AWS_SECRET_ACCESS_KEY_SES: 'ninguno',
  AWS_ENDPOINT_URL: 'http://127.0.0.1:9',
});
