import { z } from 'zod';

try {
  process.loadEnvFile('.env');
} catch {
  // Containers and CI set the environment directly.
}

export const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    WEB_ORIGIN: z.url(),
    SMTP_URL: z.string().min(1),
    MAIL_FROM: z.string().min(1),
    UPLOAD_DIR: z.string().min(1).default('uploads'),
    /** 32 random bytes in base64. Encrypts bank and tax details. Losing it loses them. */
    DATA_KEY: z.base64().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes in base64'),
    /** Amazon SES. The access key itself is read by Amazon's library from AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY. */
    AWS_REGION: z.string().optional(),
    /** The S3 bucket Amazon SES puts received mail in. */
    MAIL_BUCKET: z.string().optional(),
    /** Reads received mail from a local folder instead, for testing. */
    MAIL_DROP_DIR: z.string().optional(),
    /** Set only when every request passes through Cloudflare. */
    BEHIND_CLOUDFLARE: z.stringbool().default(false),
    PORT: z.coerce.number().default(4200),
    HOST: z.string().default('127.0.0.1'),
    /** Where the web server in front of this runs. Only that address may say who a visitor is. */
    TRUST_PROXY: z.enum(['loopback', 'uniquelocal']).default('loopback'),
    NODE_ENV: z.string().default('development'),
  })
  .parse(process.env);
