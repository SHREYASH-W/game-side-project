/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['lucide-react'],
  // Keep the AWS credential chain, pg driver and Prisma adapter external to the
  // server bundle so SigV4 signing and native Prisma engine files work in
  // Amplify's deployed runtime.
  serverExternalPackages: [
    '@aws-amplifygen3/db-js',
    '@aws-amplifygen3/auth-js',
    '@prisma/adapter-pg',
    '@prisma/client',
    'pg',
  ],
};

export default nextConfig;
