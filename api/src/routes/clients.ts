import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  createClientSchema,
  editClientSchema,
  clientIdSchema,
  clientEmptyQuerySchema,
  clientListQuerySchema,
  clientSchema,
  clientListSchema,
  clientDetailSchema,
  clientDuplicateWarningSchema,
  errorResponseSchema,
} from '@mccarriviera/shared';
import { requireSession } from '../route-policy.js';
import { ClientFailure, type Clients } from '../clients.js';

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  404: errorResponseSchema,
  500: errorResponseSchema,
  503: errorResponseSchema,
};
export function registerClients(app: FastifyInstance, clients?: Clients) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const service = () => {
    if (!clients) throw new ClientFailure(503, 'clients_unavailable');
    return clients;
  };
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.routeOptions.url?.startsWith('/api/clients'))
      reply.header('cache-control', 'no-store');
    return payload;
  });
  api.get(
    '/api/clients',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'listClients',
        querystring: clientListQuerySchema,
        response: { 200: clientListSchema, ...errors },
      },
    },
    async (request) => service().list(request.query),
  );
  api.post(
    '/api/clients',
    {
      preHandler: requireSession,
      bodyLimit: 16384,
      schema: {
        operationId: 'createClient',
        querystring: clientEmptyQuerySchema,
        body: createClientSchema,
        response: {
          201: clientSchema,
          200: clientDuplicateWarningSchema,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const result = await service().create(
        request.staff!.staffId,
        request.body,
      );
      if (result.outcome === 'duplicates') return reply.code(200).send(result);
      return reply.code(201).send(result.client);
    },
  );
  api.get(
    '/api/clients/:id',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'getClient',
        params: clientIdSchema,
        querystring: clientEmptyQuerySchema,
        response: { 200: clientDetailSchema, ...errors },
      },
    },
    async (request) => service().detail(request.params.id),
  );
  api.patch(
    '/api/clients/:id',
    {
      preHandler: requireSession,
      bodyLimit: 16384,
      schema: {
        operationId: 'editClient',
        params: clientIdSchema,
        querystring: clientEmptyQuerySchema,
        body: editClientSchema,
        response: { 200: clientSchema, ...errors },
      },
    },
    async (request) =>
      service().edit(request.staff!.staffId, request.params.id, request.body),
  );
}
