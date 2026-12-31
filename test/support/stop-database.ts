import { execFileSync } from 'node:child_process';

export default function stopDatabase()
{
  execFileSync('docker', ['rm', '-f', process.env.TEST_DB_CONTAINER!]);
}
