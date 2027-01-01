import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getFirestoreInstance,
  isVercelRuntime,
  parseDedicatedServiceAccountEnv,
  parseWifConfig,
  resolveFirebaseAuthMode,
} from './firestoreAdmin.ts';

test('isVercelRuntime detects Vercel environment flags accurately', () => {
  assert.equal(isVercelRuntime({}), false);
  assert.equal(isVercelRuntime({ NODE_ENV: 'production' }), false);
  assert.equal(isVercelRuntime({ VERCEL: '1' }), true);
  assert.equal(isVercelRuntime({ VERCEL: 'true' }), true);
  assert.equal(isVercelRuntime({ VERCEL_ENV: 'production' }), true);
  assert.equal(isVercelRuntime({ VERCEL_ENV: 'preview' }), true);
});

test('parseWifConfig validates and normalizes WIF provider resource names', () => {
  assert.equal(parseWifConfig({}), null);

  const normalized = parseWifConfig({
    GCP_WORKLOAD_IDENTITY_PROVIDER:
      'projects/123456789/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc',
    GCP_SERVICE_ACCOUNT_EMAIL: 'scholargate-vercel@my-proj.iam.gserviceaccount.com',
  });
  assert.deepEqual(normalized, {
    audience:
      '//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc',
    serviceAccountEmail: 'scholargate-vercel@my-proj.iam.gserviceaccount.com',
  });

  const fullAudience = parseWifConfig({
    GCP_WORKLOAD_IDENTITY_PROVIDER:
      '//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc',
    GCP_SERVICE_ACCOUNT_EMAIL: 'scholargate-vercel@my-proj.iam.gserviceaccount.com',
  });
  assert.equal(
    fullAudience?.audience,
    '//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc',
  );

  assert.throws(
    () =>
      parseWifConfig({
        GCP_WORKLOAD_IDENTITY_PROVIDER:
          'projects/123/locations/global/workloadIdentityPools/p/providers/v',
      }),
    /Both GCP_WORKLOAD_IDENTITY_PROVIDER and GCP_SERVICE_ACCOUNT_EMAIL are required/,
  );

  assert.throws(
    () =>
      parseWifConfig({
        GCP_WORKLOAD_IDENTITY_PROVIDER: 'invalid-provider',
        GCP_SERVICE_ACCOUNT_EMAIL: 'sa@my-proj.iam.gserviceaccount.com',
      }),
    /Invalid GCP_WORKLOAD_IDENTITY_PROVIDER format/,
  );

  assert.throws(
    () =>
      parseWifConfig({
        GCP_WORKLOAD_IDENTITY_PROVIDER:
          'projects/123/locations/global/workloadIdentityPools/p/providers/v',
        GCP_SERVICE_ACCOUNT_EMAIL: 'not-an-email',
      }),
    /Invalid GCP_SERVICE_ACCOUNT_EMAIL format/,
  );
});

test('parseDedicatedServiceAccountEnv parses escaped PEM keys and base64 JSON safely', () => {
  assert.equal(parseDedicatedServiceAccountEnv({}), null);

  const syntheticPem = '-----BEGIN PRIVATE KEY-----\\nSYNTHETIC_TEST_DATA\\n-----END PRIVATE KEY-----';
  const parsedDirect = parseDedicatedServiceAccountEnv(
    {
      FIREBASE_CLIENT_EMAIL: 'sa@test-proj.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: syntheticPem,
    },
    'test-proj',
  );
  assert.equal(parsedDirect?.clientEmail, 'sa@test-proj.iam.gserviceaccount.com');
  assert.equal(parsedDirect?.projectId, 'test-proj');
  assert.equal(parsedDirect?.privateKey?.includes('\nSYNTHETIC_TEST_DATA\n'), true);

  const b64 = Buffer.from(
    JSON.stringify({
      project_id: 'test-proj',
      client_email: 'b64@test-proj.iam.gserviceaccount.com',
      private_key: syntheticPem,
    }),
    'utf8',
  ).toString('base64');
  const parsedB64 = parseDedicatedServiceAccountEnv(
    { FIREBASE_SERVICE_ACCOUNT_JSON_BASE64: b64 },
    'test-proj',
  );
  assert.equal(parsedB64?.clientEmail, 'b64@test-proj.iam.gserviceaccount.com');
  assert.equal(parsedB64?.projectId, 'test-proj');

  assert.throws(
    () =>
      parseDedicatedServiceAccountEnv(
        { FIREBASE_SERVICE_ACCOUNT_JSON_BASE64: b64 },
        'different-project',
      ),
    /does not match configured FIREBASE_PROJECT_ID/,
  );

  assert.throws(
    () =>
      parseDedicatedServiceAccountEnv({
        FIREBASE_CLIENT_EMAIL: 'sa@test-proj.iam.gserviceaccount.com',
      }),
    /Incomplete dedicated service account credentials/,
  );

  assert.throws(
    () =>
      parseDedicatedServiceAccountEnv({
        FIREBASE_SERVICE_ACCOUNT_JSON_BASE64: 'not-valid-json-or-base64!!!',
      }),
    /invalid or malformed/,
  );
});

test('resolveFirebaseAuthMode fails closed on Vercel without WIF or dedicated credentials', () => {
  assert.throws(
    () => resolveFirebaseAuthMode({ VERCEL: '1', NODE_ENV: 'production' }, 'test-proj'),
    /Vercel runtime requires Google Workload Identity Federation/,
  );

  const wifMode = resolveFirebaseAuthMode(
    {
      VERCEL: '1',
      GCP_WORKLOAD_IDENTITY_PROVIDER:
        'projects/12345/locations/global/workloadIdentityPools/vercel/providers/oidc',
      GCP_SERVICE_ACCOUNT_EMAIL: 'sa@test-proj.iam.gserviceaccount.com',
      FIREBASE_CLIENT_EMAIL: 'fallback@test-proj.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----',
    },
    'test-proj',
  );
  assert.equal(wifMode.mode, 'wif');

  const adcMode = resolveFirebaseAuthMode({ NODE_ENV: 'development' }, 'test-proj');
  assert.equal(adcMode.mode, 'adc');
});

test('getFirestoreInstance initializes Firestore directly in Vercel WIF mode without invalid-credential error', () => {
  const db = getFirestoreInstance({
    VERCEL: '1',
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'it-department-test-8f087',
    GCP_WORKLOAD_IDENTITY_PROVIDER:
      'projects/929184886553/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc',
    GCP_SERVICE_ACCOUNT_EMAIL: 'scholargate-vercel-447@it-department-test-8f087.iam.gserviceaccount.com',
  });
  assert.equal(typeof db.collection, 'function');
  assert.equal(typeof db.runTransaction, 'function');
});
