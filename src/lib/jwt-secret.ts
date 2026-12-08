const WEAK_SECRETS = new Set([
  'your-secret-key',
  'secret',
  'jwtsecret',
  'jwt_secret',
  'top_secret',
  'top-secret',
  'changeme',
  'password',
  '123456',
  '1234567890',
  'development',
  'dev',
  'test',
  'nextauth',
  'nextauth_secret',
]);

const MIN_LENGTH = 32;

/**
 * Fail hard when JWT_SECRET is missing or weak — never fall back to a shared default.
 * Used by Admin JWT, Vendor JWT, and NextAuth.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error(
      'JWT_SECRET environment variable is required (min 32 characters, non-placeholder)'
    );
  }

  const normalized = secret.toLowerCase();
  if (WEAK_SECRETS.has(normalized) || secret.length < MIN_LENGTH) {
    throw new Error(
      `JWT_SECRET is too weak. Use a random string of at least ${MIN_LENGTH} characters (no placeholders like "your-secret-key").`
    );
  }

  return secret;
}
