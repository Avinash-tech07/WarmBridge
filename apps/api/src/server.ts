import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";

const env = loadEnv();
const app = createApp(env);

app.listen(env.port, () => {
  console.info(
    JSON.stringify({
      level: "info",
      message: "WarmBridge API listening",
      port: env.port,
      nodeEnv: env.nodeEnv,
      region: env.awsRegion
    })
  );
});
