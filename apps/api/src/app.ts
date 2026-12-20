import {Table,type Store} from "./modules/realtime/store.js";
import {realtimeRoutes} from "./modules/realtime/routes.js";
import express, { type Express } from "express";
import { loadEnv, type ApiEnv } from "./config/env.js";
import { createCorsMiddleware } from "./middleware/cors.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import {
  createAuthDependencies,
  type AuthDependencies
} from "./modules/auth/cognito.js";
import { createApiRouter } from "./modules/index.js";
import {
  createGeoPlacesProvider,
  type GeoPlacesProvider
} from "./modules/locations/geoPlacesProvider.js";
import {
  createRazorpayClient,
  type RazorpayClient
} from "./modules/payments/razorpayClient.js";
import {
  createStorageAdapter,
  type ObjectStorageAdapter
} from "./modules/uploads/s3Storage.js";
import type { ApiRepositories } from "./repositories/contracts.js";
import {
  createDynamoRepositories,
  createUnconfiguredRepositories
} from "./repositories/dynamodb.repositories.js";

export interface CreateAppOptions {
  realtime?:Store;
  env?: ApiEnv;
  auth?: AuthDependencies;
  repositories?: ApiRepositories;
  storage?: ObjectStorageAdapter;
  razorpay?: RazorpayClient;
  geoProvider?: GeoPlacesProvider;
  inviteHmacSecret?: string;
  otpHmacSecret?: string;
  now?: () => Date;
}

function isApiEnv(value: ApiEnv | CreateAppOptions): value is ApiEnv {
  return "port" in value && "allowedOrigins" in value;
}

function resolveDefaultRepositories(env: ApiEnv): ApiRepositories {
  if (!env.dynamoDbTableName) {
    return createUnconfiguredRepositories();
  }
  return createDynamoRepositories({
    region: env.awsRegion,
    tableName: env.dynamoDbTableName
  });
}

export function createApp(
  envOrOptions: ApiEnv | CreateAppOptions = {}
): Express {
  const options: CreateAppOptions = isApiEnv(envOrOptions)
    ? { env: envOrOptions }
    : envOrOptions;

  const env = options.env ?? loadEnv();
  const auth = options.auth ?? createAuthDependencies(env);
  const repositories = options.repositories ?? resolveDefaultRepositories(env);
  const storage = options.storage ?? createStorageAdapter(env);
  const razorpay = options.razorpay ?? createRazorpayClient(env);
  const geoProvider = options.geoProvider ?? createGeoPlacesProvider(env);
  const inviteHmacSecret =
    "inviteHmacSecret" in options
      ? options.inviteHmacSecret
      : env.inviteHmacSecret;
  const otpHmacSecret =
    "otpHmacSecret" in options ? options.otpHmacSecret : env.otpHmacSecret;

  const app = express();

  app.disable("x-powered-by");
  app.use(requestIdMiddleware);
  app.use(createCorsMiddleware(env.allowedOrigins));
  app.use(
    "/payments/webhook",
    express.raw({ type: () => true, limit: "128kb" })
  );
  app.use(express.json({ limit: "64kb" }));

  if(options.realtime||env.dynamoDbTableName) app.use(realtimeRoutes(options.realtime??new Table(env.dynamoDbTableName!),repositories,auth.verifier,otpHmacSecret||inviteHmacSecret));
  app.use(
    createApiRouter({
      auth,
      repositories,
      storage,
      razorpay,
      geoProvider,
      inviteHmacSecret,
      otpHmacSecret,
      now: options.now
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
