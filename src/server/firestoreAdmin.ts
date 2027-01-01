import fs from 'node:fs';
import path from 'node:path';
import { getVercelOidcToken } from '@vercel/oidc';
import {
  cert,
  getApp,
  getApps,
  initializeApp,
  type Credential,
  type GoogleOAuthAccessToken,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getFirestore, Firestore, type Settings } from 'firebase-admin/firestore';
import { GoogleAuth, IdentityPoolClient } from 'google-auth-library';

export interface FirebaseRuntimeConfig {
  projectId: string;
  databaseId: string | null;
}

export interface WifConfig {
  audience: string;
  serviceAccountEmail: string;
}

interface AppletConfigFile {
  projectId?: unknown;
  firestoreDatabaseId?: unknown;
}

const configuredFirestoreDbs = new WeakSet<Firestore>();
const cachedWifFirestoreDbs = new Map<string, Firestore>();

const WIF_AUDIENCE_REGEX =
  /^\/\/iam\.googleapis\.com\/projects\/[^/\s]+\/locations\/[^/\s]+\/workloadIdentityPools\/[^/\s]+\/providers\/[^/\s]+$/;

export function isVercelRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VERCEL === '1' || env.VERCEL === 'true' || Boolean(env.VERCEL_ENV?.trim());
}

function readAppletConfigFile(): AppletConfigFile {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as AppletConfigFile) : {};
  } catch {
    return {};
  }
}

export function resolveFirestoreConfig(
  env: NodeJS.ProcessEnv = process.env,
): FirebaseRuntimeConfig {
  const fileConfig = readAppletConfigFile();
  const envProjectId = env.FIREBASE_PROJECT_ID?.trim() || '';
  const fileProjectId =
    typeof fileConfig.projectId === 'string' ? fileConfig.projectId.trim() : '';
  const projectId = envProjectId || fileProjectId;

  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error(
      'Firebase projectId is missing or still set to a placeholder. Configure firebase-applet-config.json or FIREBASE_PROJECT_ID.',
    );
  }

  const envDatabaseId = env.FIRESTORE_DATABASE_ID?.trim() || '';
  const fileDatabaseId =
    typeof fileConfig.firestoreDatabaseId === 'string' ? fileConfig.firestoreDatabaseId.trim() : '';
  const rawDatabaseId = envDatabaseId || fileDatabaseId;

  const databaseId =
    !rawDatabaseId ||
    rawDatabaseId === '(default)' ||
    rawDatabaseId === 'remixed-firestore-database-id'
      ? null
      : rawDatabaseId;

  return { projectId, databaseId };
}

export function parseWifConfig(env: NodeJS.ProcessEnv = process.env): WifConfig | null {
  const rawProvider = env.GCP_WORKLOAD_IDENTITY_PROVIDER?.trim() || '';
  const rawEmail = env.GCP_SERVICE_ACCOUNT_EMAIL?.trim() || '';

  if (!rawProvider && !rawEmail) {
    return null;
  }
  if (!rawProvider || !rawEmail) {
    throw new Error(
      'Both GCP_WORKLOAD_IDENTITY_PROVIDER and GCP_SERVICE_ACCOUNT_EMAIL are required when configuring Workload Identity Federation.',
    );
  }

  const audience = rawProvider.startsWith('//iam.googleapis.com/')
    ? rawProvider
    : rawProvider.startsWith('projects/')
      ? `//iam.googleapis.com/${rawProvider}`
      : rawProvider;

  if (!WIF_AUDIENCE_REGEX.test(audience)) {
    throw new Error(
      'Invalid GCP_WORKLOAD_IDENTITY_PROVIDER format. Expected projects/<projectNumber>/locations/<location>/workloadIdentityPools/<pool>/providers/<provider>.',
    );
  }

  if (!/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(rawEmail)) {
    throw new Error('Invalid GCP_SERVICE_ACCOUNT_EMAIL format.');
  }

  return {
    audience,
    serviceAccountEmail: rawEmail,
  };
}

export function parseDedicatedServiceAccountEnv(
  env: NodeJS.ProcessEnv = process.env,
  expectedProjectId?: string,
): ServiceAccount | null {
  const jsonBase64 = env.FIREBASE_SERVICE_ACCOUNT_JSON_BASE64?.trim() || '';
  const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim() || '';
  const rawPrivateKey = env.FIREBASE_PRIVATE_KEY?.trim() || '';

  if (!jsonBase64 && !clientEmail && !rawPrivateKey) {
    return null;
  }

  let parsedProjectId: string | undefined;
  let resolvedEmail = clientEmail;
  let resolvedKey = rawPrivateKey;

  if (jsonBase64) {
    let parsed: Record<string, unknown>;
    try {
      const decoded = Buffer.from(jsonBase64, 'base64').toString('utf8');
      const obj = JSON.parse(decoded);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error('not an object');
      }
      parsed = obj as Record<string, unknown>;
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON_BASE64 is invalid or malformed.');
    }

    parsedProjectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined;
    resolvedEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    resolvedKey = typeof parsed.private_key === 'string' ? parsed.private_key.trim() : '';
  }

  if (!resolvedEmail || !resolvedKey) {
    throw new Error(
      'Incomplete dedicated service account credentials. Provide both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY (or valid FIREBASE_SERVICE_ACCOUNT_JSON_BASE64).',
    );
  }

  const normalizedKey = resolvedKey.replace(/\\n/g, '\n');
  if (!normalizedKey.includes('BEGIN PRIVATE KEY') && !normalizedKey.includes('BEGIN RSA PRIVATE KEY')) {
    throw new Error('Invalid FIREBASE_PRIVATE_KEY format.');
  }

  if (expectedProjectId && parsedProjectId && parsedProjectId !== expectedProjectId) {
    throw new Error('Service account credential project_id does not match configured FIREBASE_PROJECT_ID.');
  }

  return {
    projectId: parsedProjectId || expectedProjectId,
    clientEmail: resolvedEmail,
    privateKey: normalizedKey,
  };
}

export function createWifIdentityPoolClient(wif: WifConfig): IdentityPoolClient {
  const impersonationUrl = `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(
    wif.serviceAccountEmail,
  )}:generateAccessToken`;

  return new IdentityPoolClient({
    type: 'external_account',
    audience: wif.audience,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url: impersonationUrl,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    subject_token_supplier: {
      async getSubjectToken() {
        const token = await getVercelOidcToken();
        if (!token) {
          throw new Error(
            'Vercel OIDC token unavailable. Enable OIDC in Vercel Project Settings -> Security.',
          );
        }
        return token;
      },
    },
  });
}

export function createWifGoogleAuth(wif: WifConfig): GoogleAuth {
  const client = createWifIdentityPoolClient(wif);
  return new GoogleAuth({ authClient: client });
}

export function createWifCredential(wif: WifConfig): Credential {
  const client = createWifIdentityPoolClient(wif);

  return {
    async getAccessToken(): Promise<GoogleOAuthAccessToken> {
      const response = await client.getAccessToken();
      if (!response?.token) {
        throw new Error('Failed to exchange Vercel OIDC token for GCP access token.');
      }
      const expiryDate = client.credentials?.expiry_date;
      const expiresIn =
        typeof expiryDate === 'number'
          ? Math.max(60, Math.floor((expiryDate - Date.now()) / 1000))
          : 3600;
      return {
        access_token: response.token,
        expires_in: expiresIn,
      };
    },
  };
}

export type AuthMode = 'wif' | 'service_account_env' | 'adc';

export function resolveFirebaseAuthMode(
  env: NodeJS.ProcessEnv = process.env,
  expectedProjectId?: string,
):
  | { mode: 'wif'; wif: WifConfig }
  | { mode: 'service_account_env'; serviceAccount: ServiceAccount }
  | { mode: 'adc' } {
  const wif = parseWifConfig(env);
  if (wif) {
    return { mode: 'wif', wif };
  }

  const serviceAccount = parseDedicatedServiceAccountEnv(env, expectedProjectId);
  if (serviceAccount) {
    return { mode: 'service_account_env', serviceAccount };
  }

  if (isVercelRuntime(env)) {
    throw new Error(
      'Vercel runtime requires Google Workload Identity Federation (GCP_WORKLOAD_IDENTITY_PROVIDER and GCP_SERVICE_ACCOUNT_EMAIL) or dedicated server credentials.',
    );
  }

  return { mode: 'adc' };
}

export function getFirestoreInstance(env: NodeJS.ProcessEnv = process.env): Firestore {
  const { projectId, databaseId } = resolveFirestoreConfig(env);
  const auth = resolveFirebaseAuthMode(env, projectId);

  // firebase-admin's getFirestore(app) only accepts ServiceAccountCredential or ADC and rejects
  // custom Credential objects. For Workload Identity Federation, construct Firestore directly with GoogleAuth.
  if (auth.mode === 'wif') {
    const cacheKey = `${projectId}:${databaseId ?? '(default)'}:${auth.wif.audience}:${auth.wif.serviceAccountEmail}`;
    const cached = cachedWifFirestoreDbs.get(cacheKey);
    if (cached) {
      return cached;
    }

    const wifSettings: Settings & { auth: GoogleAuth } = {
      projectId,
      ...(databaseId ? { databaseId } : {}),
      auth: createWifGoogleAuth(auth.wif),
      preferRest: isVercelRuntime(env),
      ignoreUndefinedProperties: true,
    };
    const db = new Firestore(wifSettings);
    configuredFirestoreDbs.add(db);
    cachedWifFirestoreDbs.set(cacheKey, db);
    return db;
  }

  let app;
  if (getApps().length > 0) {
    app = getApp();
  } else if (auth.mode === 'service_account_env') {
    app = initializeApp({
      projectId,
      credential: cert(auth.serviceAccount),
    });
  } else {
    app = initializeApp({ projectId });
  }

  const db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);

  if (!configuredFirestoreDbs.has(db)) {
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // settings() may throw if already initialized in hot reload / test contexts
    }
    configuredFirestoreDbs.add(db);
  }

  return db;
}

export function isFirestorePermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === 7 || e.code === 'PERMISSION_DENIED' || e.code === 'permission-denied') {
    return true;
  }
  const msg = typeof e.message === 'string' ? e.message : '';
  return msg.includes('PERMISSION_DENIED') || msg.includes('Missing or insufficient permissions');
}
