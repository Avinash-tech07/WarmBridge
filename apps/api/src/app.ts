import express, { type Express } from "express";
import { loadEnv, type ApiEnv } from "./config/env.js";
import { createCorsMiddleware } from "./middleware/cors.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import { createApiRouter } from "./modules/index.js";

export function createApp(env: ApiEnv = loadEnv()): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(requestIdMiddleware);
  app.use(createCorsMiddleware(env.allowedOrigins));
  app.use(express.json({ limit: "64kb" }));

  app.use(createApiRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
