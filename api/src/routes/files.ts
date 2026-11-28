import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  requestUploadSchema,
  uploadLinkSchema,
  verifiedUploadSchema,
  fileIdSchema,
  fileQuerySchema,
  downloadLinkSchema,
  errorResponseSchema,
} from '@mccarriviera/shared';
import { requireSession } from '../route-policy.js';
import { FileFailure, type Uploads } from '../uploads.js';
import type { FileDownloads } from '../file-downloads.js';
import { FILE_CACHE_CONTROL } from '../storage.js';

export interface Files {
  uploads: Uploads;
  downloads: FileDownloads;
}
const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
  500: errorResponseSchema,
  503: errorResponseSchema,
};
export function registerFiles(app: FastifyInstance, files?: Files) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const available = () => {
    if (!files) throw new FileFailure(503, 'files_unavailable');
    return files;
  };
  api.post(
    '/api/uploads',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'requestUpload',
        body: requestUploadSchema,
        querystring: fileQuerySchema,
        response: { 201: uploadLinkSchema, ...errors },
      },
    },
    async (request, reply) => {
      const link = await available().uploads.request(
        request.staff!.staffId,
        request.body,
      );
      return reply
        .header('cache-control', FILE_CACHE_CONTROL)
        .code(201)
        .send(link);
    },
  );
  api.post(
    '/api/uploads/:id/confirm',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'confirmUpload',
        params: fileIdSchema,
        querystring: fileQuerySchema,
        response: { 200: verifiedUploadSchema, ...errors },
      },
    },
    async (request, reply) => {
      if (request.body !== undefined)
        throw new FileFailure(400, 'invalid_request');
      return reply
        .header('cache-control', FILE_CACHE_CONTROL)
        .send(
          await available().uploads.confirm(
            request.staff!.staffId,
            request.params.id,
          ),
        );
    },
  );
  api.get(
    '/api/photos/:id/download',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'downloadPhoto',
        params: fileIdSchema,
        querystring: fileQuerySchema,
        response: { 200: downloadLinkSchema, ...errors },
      },
    },
    async (request, reply) =>
      reply
        .header('cache-control', FILE_CACHE_CONTROL)
        .send(await available().downloads.photo(request.params.id)),
  );
  api.get(
    '/api/client-documents/:id/download',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'downloadClientDocument',
        params: fileIdSchema,
        querystring: fileQuerySchema,
        response: { 200: downloadLinkSchema, ...errors },
      },
    },
    async (request, reply) =>
      reply
        .header('cache-control', FILE_CACHE_CONTROL)
        .send(await available().downloads.clientDocument(request.params.id)),
  );
}
