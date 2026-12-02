import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';

function readDatabaseParameter() {
  const name = process.env.DATABASE_URL_PARAMETER_NAME?.trim();
  if (!name) throw new Error('DATABASE_URL_PARAMETER_NAME is required');

  const result = spawnSync(
    'aws',
    ['ssm', 'get-parameter', '--name', name, '--with-decryption', '--output', 'json', '--no-cli-pager'],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error('Unable to read the configured database parameter from SSM');

  let parameter;
  try {
    parameter = JSON.parse(result.stdout).Parameter;
  } catch {
    throw new Error('SSM returned an invalid database parameter response');
  }
  if (parameter?.Type !== 'SecureString' || typeof parameter.Value !== 'string' || !parameter.Value.trim()) {
    throw new Error('The configured database parameter must be a nonempty SecureString');
  }
  return parameter.Value;
}

function verifiedDatabaseUrl(rawUrl, caPath) {
  const url = URL.parse(rawUrl);
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new Error('The database parameter must contain a valid PostgreSQL URL');
  }
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslaccept', 'strict');
  url.searchParams.set('sslcert', caPath);
  return url;
}

async function maskCredentials(values) {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const commands = [...new Set(values)]
    .filter(Boolean)
    .map((value) => `::add-mask::${value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}\n`);
  await new Promise((done) => process.stdout.write(commands.join(''), done));
}

async function migrate() {
  const image = process.argv[2];
  if (!image) throw new Error('Pass the locally built Memory Service migration image');

  const caPath = resolve(import.meta.dirname, 'database-ca.pem');
  if (!statSync(caPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Restore infra/aws/database-ca.pem before running database migrations');
  }

  const containerCaPath = '/run/second-memory/database-ca.pem';
  const rawUrl = readDatabaseParameter();
  const url = verifiedDatabaseUrl(rawUrl, containerCaPath);
  const databaseUrl = url.toString();
  await maskCredentials([rawUrl, databaseUrl, url.password, decodeURIComponent(url.password)]);

  const result = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--pull=never',
      '--workdir',
      '/workspace',
      '--entrypoint',
      'pnpm',
      '--mount',
      `type=bind,source=${caPath},target=${containerCaPath},readonly`,
      '--env',
      'DATABASE_URL',
      image,
      '--config.verify-deps-before-run=false',
      '--filter',
      '@second-memory/memory-service',
      'db:migrate:deploy',
    ],
    {
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    },
  );
  if (result.error) throw new Error('Unable to start the Memory Service migration command');
  process.exitCode = result.status ?? 1;
}

try {
  await migrate();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
