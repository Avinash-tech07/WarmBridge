export const publicEnv = {
  apiBaseUrl:
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "http://localhost:4000"
};
