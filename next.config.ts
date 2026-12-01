import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  // ✅ FIX 1: Allow access from other devices
  allowedDevOrigins: ["192.168.4.64", "192.168.4.82", "192.168.4.89", "192.168.7.9"],

  redirects: async () => [
    { source: "/cart", destination: "/?openCart=1", permanent: false },
    { source: "/begin_checkout", destination: "/checkout", permanent: true },
    { source: "/begin-checkout", destination: "/checkout", permanent: true },
  ],

  headers: async () => [
    {
      source: "/favicon.ico",
      headers: [
        { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Content-Type", value: "image/x-icon" },
      ],
    },
    {
      source: "/icon-:size.png",
      headers: [
        { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Content-Type", value: "image/png" },
      ],
    },
    {
      source: "/apple-touch-icon.png",
      headers: [
        { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Content-Type", value: "image/png" },
      ],
    },
    {
      source: "/icon.png",
      headers: [
        { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Content-Type", value: "image/png" },
      ],
    },
  ],

  // Resize/WebP via Next image optimizer for fast WebP compression without slow AVIF CPU stalls
  images: {
    unoptimized: false,
    contentDispositionType: "inline",
    formats: ["image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [64, 96, 128, 256, 384, 480],
    qualities: [60, 65, 70, 75, 80, 85, 95],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "images.pexels.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "**.googleusercontent.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "imagedelivery.net",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "assets.mairiijewels.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "api.mairiijewels.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "mairiijewels.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "www.mairiijewels.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "**.r2.dev",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "**.pages.dev",
        pathname: "/**",
      },
      {
        protocol: "http",
        hostname: "localhost",
        port: "4000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "127.0.0.1",
        port: "4000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "192.168.4.64",
        port: "4000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "192.168.4.82",
        port: "4000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "192.168.4.89",
        port: "4000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "localhost",
        port: "5000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "127.0.0.1",
        port: "5000",
        pathname: "/uploads/**",
      },
    ],
  },
};

export default nextConfig;