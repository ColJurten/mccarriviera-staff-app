import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  createVehicleSchema,
  editVehicleSchema,
  vehicleIdSchema,
  vehicleEmptyQuerySchema,
  vehicleListQuerySchema,
  vehicleSchema,
  vehicleListSchema,
  vehicleDetailSchema,
  errorResponseSchema,
} from '@mccarriviera/shared';
import { requireSession } from '../route-policy.js';
import { VehicleFailure, type Vehicles } from '../vehicles.js';

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
  500: errorResponseSchema,
  503: errorResponseSchema,
};
export function registerVehicles(app: FastifyInstance, vehicles?: Vehicles) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const service = () => {
    if (!vehicles) throw new VehicleFailure(503, 'vehicles_unavailable');
    return vehicles;
  };
  // Apply to errors and generated HEAD responses as well as successes.
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.routeOptions.url?.startsWith('/api/vehicles'))
      reply.header('cache-control', 'no-store');
    return payload;
  });
  api.post(
    '/api/vehicles',
    {
      preHandler: requireSession,
      bodyLimit: 8192,
      schema: {
        operationId: 'createVehicle',
        body: createVehicleSchema,
        querystring: vehicleEmptyQuerySchema,
        response: { 201: vehicleSchema, ...errors },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service().create(request.staff!.staffId, request.body)),
  );
  api.get(
    '/api/vehicles',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'listVehicles',
        querystring: vehicleListQuerySchema,
        response: { 200: vehicleListSchema, ...errors },
      },
    },
    async (request) => service().list(request.query),
  );
  api.get(
    '/api/vehicles/:id',
    {
      preHandler: requireSession,
      schema: {
        operationId: 'getVehicle',
        params: vehicleIdSchema,
        querystring: vehicleEmptyQuerySchema,
        response: { 200: vehicleDetailSchema, ...errors },
      },
    },
    async (request) => service().detail(request.params.id),
  );
  api.patch(
    '/api/vehicles/:id',
    {
      preHandler: requireSession,
      bodyLimit: 8192,
      schema: {
        operationId: 'editVehicle',
        params: vehicleIdSchema,
        body: editVehicleSchema,
        querystring: vehicleEmptyQuerySchema,
        response: { 200: vehicleSchema, ...errors },
      },
    },
    async (request) =>
      service().edit(request.staff!.staffId, request.params.id, request.body),
  );
  for (const action of ['archive', 'restore'] as const) {
    api.post(
      `/api/vehicles/:id/${action}`,
      {
        preHandler: requireSession,
        schema: {
          operationId:
            action === 'archive' ? 'archiveVehicle' : 'restoreVehicle',
          params: vehicleIdSchema,
          querystring: vehicleEmptyQuerySchema,
          response: { 200: vehicleSchema, ...errors },
        },
      },
      async (request) => {
        if (request.body !== undefined)
          throw new VehicleFailure(400, 'invalid_request');
        return service().transition(
          request.staff!.staffId,
          request.params.id,
          action,
        );
      },
    );
  }
}
