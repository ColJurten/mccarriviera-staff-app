import { createHash } from 'node:crypto';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { FileType } from '@mccarriviera/shared';
import type { Config } from './config.js';

export const LINK_SECONDS = 300;
export const FILE_CACHE_CONTROL =
  'private, no-store, no-cache, max-age=0, must-revalidate';
export type FileBucket =
  | 'condition-photos'
  | 'client-documents'
  | 'vehicle-documents'
  | 'signatures'
  | 'contract-pdfs';
export class InvalidStoredFile extends Error {
  constructor() {
    super('Invalid stored file');
  }
}
export interface StoredFile {
  size: number;
  contentType: FileType | null;
  sha256: string;
  etag: string;
}
export function recognizeFile(bytes: Uint8Array): FileType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (
    Buffer.from(bytes.subarray(0, 8)).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    )
  )
    return 'image/png';
  if (Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from('%PDF-')))
    return 'application/pdf';
  return null;
}
function linkLifetime(expiresIn: number) {
  if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > LINK_SECONDS)
    throw new Error('Invalid link lifetime');
  return expiresIn;
}

export function createStorage(config: Config) {
  const settings = {
    region: config.S3_REGION,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED' as const,
    maxAttempts: 1,
  };
  const client = new S3Client({ ...settings, endpoint: config.S3_ENDPOINT });
  const signer = new S3Client({
    ...settings,
    endpoint: config.S3_PUBLIC_ENDPOINT ?? config.S3_ENDPOINT,
  });
  const buckets = {
    'condition-photos': config.S3_CONDITION_PHOTOS_BUCKET,
    'client-documents': config.S3_CLIENT_DOCUMENTS_BUCKET,
    'vehicle-documents': config.S3_VEHICLE_DOCUMENTS_BUCKET,
    signatures: config.S3_SIGNATURES_BUCKET,
    'contract-pdfs': config.S3_CONTRACT_PDFS_BUCKET,
    incoming: config.S3_INCOMING_BUCKET,
  };
  async function inspect(
    bucket: FileBucket | 'incoming',
    key: string,
    limit: number,
  ): Promise<StoredFile> {
    const signal = AbortSignal.timeout(15000);
    const object = await client.send(
      new GetObjectCommand({ Bucket: buckets[bucket], Key: key }),
      { abortSignal: signal },
    );
    const body = object.Body;
    if (!body) throw new InvalidStoredFile();
    try {
      if (object.ContentLength !== undefined && object.ContentLength > limit)
        throw new InvalidStoredFile();
      const hash = createHash('sha256');
      let size = 0;
      let prefix = Buffer.alloc(0);
      for await (const chunk of body as AsyncIterable<Uint8Array>) {
        size += chunk.byteLength;
        if (size > limit) throw new InvalidStoredFile();
        if (prefix.length < 8)
          prefix = Buffer.concat([
            prefix,
            Buffer.from(chunk.subarray(0, 8 - prefix.length)),
          ]);
        hash.update(chunk);
      }
      if (!size || !object.ETag) throw new InvalidStoredFile();
      return {
        size,
        sha256: hash.digest('hex'),
        contentType: recognizeFile(prefix),
        etag: object.ETag,
      };
    } finally {
      (body as { destroy?: () => void }).destroy?.();
    }
  }
  return {
    probe: async (signal: AbortSignal) => {
      await client.send(
        new HeadBucketCommand({ Bucket: config.S3_HEALTH_BUCKET }),
        { abortSignal: signal },
      );
    },
    signIncomingPut: (
      id: string,
      contentType: FileType,
      expiresIn = LINK_SECONDS,
      signingDate?: Date,
    ) =>
      getSignedUrl(
        signer,
        new PutObjectCommand({
          Bucket: buckets.incoming,
          Key: id,
          ContentType: contentType,
        }),
        {
          expiresIn: linkLifetime(expiresIn),
          signableHeaders: new Set(['content-type']),
          ...(signingDate ? { signingDate } : {}),
        },
      ),
    signGet: (
      bucket: FileBucket,
      key: string,
      expiresIn = LINK_SECONDS,
      signingDate?: Date,
    ) =>
      getSignedUrl(
        signer,
        new GetObjectCommand({
          Bucket: buckets[bucket],
          Key: key,
          ResponseCacheControl: FILE_CACHE_CONTROL,
          ResponseExpires: new Date(0),
        }),
        {
          expiresIn: linkLifetime(expiresIn),
          ...(signingDate ? { signingDate } : {}),
        },
      ),
    inspectIncoming: (id: string, limit: number) =>
      inspect('incoming', id, limit),
    inspectFiled: (bucket: FileBucket, key: string, limit: number) =>
      inspect(bucket, key, limit),
    async copyIncoming(
      id: string,
      bucket: FileBucket,
      key: string,
      etag: string,
      contentType: FileType,
    ) {
      // Callers generate a fresh ID-based key on every attempt, including retries.
      try {
        await client.send(
          new HeadObjectCommand({ Bucket: buckets[bucket], Key: key }),
          { abortSignal: AbortSignal.timeout(15000) },
        );
      } catch (error) {
        if (
          (error as { $metadata?: { httpStatusCode?: number } }).$metadata
            ?.httpStatusCode !== 404
        )
          throw error;
        await client.send(
          new CopyObjectCommand({
            Bucket: buckets[bucket],
            Key: key,
            CopySource: `${buckets.incoming}/${encodeURIComponent(id)}`,
            CopySourceIfMatch: etag,
            // Incoming clients can supply other S3 headers. Keep only the
            // verified type; never preserve their encoding or disposition.
            MetadataDirective: 'REPLACE',
            ContentType: contentType,
            CacheControl: FILE_CACHE_CONTROL,
          }),
          { abortSignal: AbortSignal.timeout(15000) },
        );
        return;
      }
      throw new Error('File key already exists');
    },
    deleteIncoming: async (id: string) => {
      await client.send(
        new DeleteObjectCommand({ Bucket: buckets.incoming, Key: id }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
    },
    close: () => {
      client.destroy();
      signer.destroy();
    },
  };
}
export type Storage = ReturnType<typeof createStorage>;
