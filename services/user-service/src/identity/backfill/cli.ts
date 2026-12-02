import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoIdentityStore } from '../dynamodb/dynamo-identity-store';
import { IdentityConflictError } from '../identity-record';
import { IdentityPrismaService } from '../postgres/identity-prisma.service';
import { IdentityBackfill } from './identity-backfill';
import { PostgresIdentityCopy } from './postgres-copy';

async function main() {
  const [mode, ...extra] = process.argv.slice(2);
  if (extra.length || (mode !== 'dry-run' && mode !== 'apply' && mode !== 'verify')) {
    console.error('Usage: identity:backfill <dry-run|apply|verify>');
    process.exitCode = 2;
    return;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  const table = process.env.USER_DATA_TABLE_NAME?.trim();
  if (!databaseUrl || !table) {
    console.error('Set DATABASE_URL and USER_DATA_TABLE_NAME explicitly. Configure the AWS region and credentials.');
    process.exitCode = 2;
    return;
  }

  const prisma = new IdentityPrismaService({ datasourceUrl: databaseUrl });
  const dynamo = new DynamoIdentityStore(new DynamoDBClient({ maxAttempts: 3 }), table);
  const job = new IdentityBackfill(new PostgresIdentityCopy(prisma), dynamo);
  try {
    const ok = await job.run(mode);
    console.log(JSON.stringify({ mode, ok, counts: job.counts }));
    if (!ok) process.exitCode = 1;
  } catch (error) {
    const failure = error instanceof IdentityConflictError ? 'conflict' : 'operation-failed';
    console.error(JSON.stringify({ mode, ok: false, failure, counts: job.counts }));
    process.exitCode = 1;
  } finally {
    dynamo.close();
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main().catch(() => {
    console.error('Identity backfill failed');
    process.exitCode = 1;
  });
}
