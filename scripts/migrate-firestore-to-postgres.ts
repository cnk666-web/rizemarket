import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { ensurePostgresSchema, getPool, isPostgresConfigured } from '../server/postgres.ts';

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val || 'nullValue' in val) return null;
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val && val.timestampValue) {
    return { __dbSentinel: 'timestamp', iso: val.timestampValue };
  }
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function decodeFirestoreDoc(fields: Record<string, FirestoreValue> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields || {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function upsertRow(
  collection: string,
  id: string,
  data: Record<string, unknown>,
  createdAt?: string,
  updatedAt?: string,
): Promise<void> {
  await getPool().query(
    `INSERT INTO app_documents (collection, id, data, created_at, updated_at)
     VALUES ($1, $2, $3::jsonb, COALESCE($4::timestamptz, NOW()), COALESCE($5::timestamptz, NOW()))
     ON CONFLICT (collection, id)
     DO UPDATE SET data = EXCLUDED.data, updated_at = COALESCE($5::timestamptz, NOW())`,
    [collection, id, JSON.stringify(data), createdAt || null, updatedAt || null],
  );
}

async function importFromJsonFile(filePath: string): Promise<number> {
  const raw = readFileSync(filePath, 'utf-8');
  const parsed = JSON.parse(raw) as Record<string, Record<string, Record<string, unknown>>>;
  let total = 0;
  for (const [collection, docs] of Object.entries(parsed)) {
    if (!docs || typeof docs !== 'object') continue;
    for (const [id, data] of Object.entries(docs)) {
      if (!data || typeof data !== 'object') continue;
      await upsertRow(collection, id, data);
      total += 1;
    }
    console.log(`  Imported ${Object.keys(docs).length} records into "${collection}".`);
  }
  return total;
}

async function importPublicFirestoreCollections(): Promise<number> {
  const cfgRaw = readFileSync('firebase-applet-config.json', 'utf-8');
  const cfg = JSON.parse(cfgRaw) as { projectId: string; firestoreDatabaseId: string };
  const queryUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:runQuery`;

  const publicCollections = ['products', 'categories', 'storeSettings', 'storePages', 'productStats'];
  let total = 0;

  for (const col of publicCollections) {
    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: col }],
          limit: 1000,
        },
      }),
    });
    if (!res.ok) {
      console.warn(`  Skipped "${col}" (HTTP ${res.status}).`);
      continue;
    }
    const rows = (await res.json()) as Array<{
      document?: {
        name: string;
        fields?: Record<string, FirestoreValue>;
        createTime?: string;
        updateTime?: string;
      };
    }>;
    let colCount = 0;
    for (const row of rows) {
      if (!row.document) continue;
      const id = row.document.name.split('/').pop() || '';
      if (!id) continue;
      const data = decodeFirestoreDoc(row.document.fields);
      await upsertRow(col, id, data, row.document.createTime, row.document.updateTime);
      colCount += 1;
      total += 1;
    }
    console.log(`  Imported ${colCount} records into "${col}".`);
  }

  return total;
}

async function main() {
  if (!isPostgresConfigured()) {
    console.error('ERROR: DATABASE_URL environment variable is required.');
    process.exit(1);
  }

  console.log('Ensuring PostgreSQL schema...');
  await ensurePostgresSchema();

  const fileArgIdx = process.argv.indexOf('--file');
  let total = 0;
  if (fileArgIdx !== -1 && process.argv[fileArgIdx + 1]) {
    const filePath = process.argv[fileArgIdx + 1];
    console.log(`Importing from JSON file: ${filePath}`);
    total = await importFromJsonFile(filePath);
  } else {
    console.log('Importing public collections from Firestore REST API...');
    total = await importPublicFirestoreCollections();
  }

  console.log(`Migration completed. Total records imported: ${total}`);
  await getPool().end();
}

main().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
