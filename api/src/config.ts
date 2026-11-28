import { isIP } from 'node:net';
import { z } from 'zod';

function storageEndpoint(value: string) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    ['http:', 'https:'].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
  );
}

const httpsOriginSchema = z
  .url()
  .refine(
    (value) =>
      URL.canParse(value) &&
      value.startsWith('https://') &&
      new URL(value).origin === value,
  );

const configSchema = z.object({
  DATABASE_URL: z
    .url()
    .refine(
      (url) =>
        URL.canParse(url) &&
        ['postgres:', 'postgresql:'].includes(new URL(url).protocol),
    ),
  S3_ENDPOINT: z.url().refine(storageEndpoint),
  S3_PUBLIC_ENDPOINT: z.url().refine(storageEndpoint).optional(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_HEALTH_BUCKET: z.string().min(1),
  S3_INCOMING_BUCKET: z.string().min(1).default('incoming'),
  S3_CONDITION_PHOTOS_BUCKET: z.string().min(1).default('condition-photos'),
  S3_CLIENT_DOCUMENTS_BUCKET: z.string().min(1).default('client-documents'),
  S3_VEHICLE_DOCUMENTS_BUCKET: z.string().min(1).default('vehicle-documents'),
  S3_SIGNATURES_BUCKET: z.string().min(1).default('signatures'),
  S3_CONTRACT_PDFS_BUCKET: z.string().min(1).default('contract-pdfs'),
  AUTH_SECRET: z
    .string()
    .min(32)
    .refine((value) => !value.startsWith('fake-')),
  AUTH_BASE_URL: httpsOriginSchema,
  AUTH_TRUSTED_ORIGINS: z
    .string()
    .transform((value) => value.split(',').map((origin) => origin.trim()))
    .pipe(z.array(httpsOriginSchema).min(1)),
  TRUSTED_PROXY_IP: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .refine((value) => isIP(value) !== 0 && !value.includes('%'))
      .optional(),
  ),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HEALTH_TIMEOUT_MS: z.coerce.number().int().min(50).max(10000).default(1500),
});

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = configSchema.safeParse(env);
  // Zod errors can contain input values: never propagate them to startup logs.
  if (!parsed.success) throw new Error('Invalid API configuration');
  return parsed.data;
}
export type Config = ReturnType<typeof readConfig>;
