import jwt from "jsonwebtoken";

// Retain the existing PostgREST query interface without a hosted Supabase service.
// Database API must be private; requests are authorized with a server-only JWT.
export function createPrivateDatabase(createClient, { env = process.env, request = fetch } = {}) {
  const endpoint = "http://db-api:3000";
  const secret = env.DB_API_JWT_SECRET;
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32)
    throw new Error("A strong DB_API_JWT_SECRET is required");
  return createClient(endpoint, "internal-placeholder", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init = {}) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.origin !== endpoint || !url.pathname.startsWith("/rest/v1/"))
        throw new Error("Blocked non-local database request");
      url.pathname = url.pathname.slice("/rest/v1".length);
      const headers = new Headers(init.headers);
      headers.delete("apikey");
      headers.set("Authorization", "Bearer " + jwt.sign({ role: "archi_app" }, secret, { expiresIn: "1m", algorithm: "HS256" }));
      return request(url, { ...init, headers, redirect: "error" });
    } }
  });
}
