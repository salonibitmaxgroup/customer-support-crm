import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";
const apiUrl = process.env.API_URL ?? "http://localhost:4000";
// The socket server is the API origin. Treat a blank NEXT_PUBLIC_SOCKET_URL as
// unset so the CSP still allows the realtime connection in production.
const socketUrl =
  process.env.NEXT_PUBLIC_SOCKET_URL?.trim().replace(/\/+$/, "") || apiUrl;
const socketWsUrl = socketUrl.replace(/^http/, "ws");
const devSocket = isProduction ? "" : " ws://localhost:3000";

// Next.js renders inline bootstrap scripts and inline styles, so
// 'unsafe-inline' is required unless a nonce-based setup is introduced.
// 'unsafe-eval' is development-only (webpack/turbopack HMR).
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'" + (isProduction ? "" : " 'unsafe-eval'"),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' " + apiUrl + " " + socketUrl + " " + socketWsUrl + devSocket,
  "form-action 'self' " + apiUrl,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(isProduction
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
