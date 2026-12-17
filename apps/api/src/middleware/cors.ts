import cors from "cors";

export function createCorsMiddleware(allowedOrigins: string[]) {
  const allowSet = new Set(allowedOrigins);

  return cors({
    origin(origin, callback) {
      // Allow same-origin / non-browser requests with no Origin header, and approved origins only.
      if (!origin || allowSet.has(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Organisation-Id",
      "Idempotency-Key",
      "X-Request-Id"
    ],
    credentials: false,
    maxAge: 600
  });
}
