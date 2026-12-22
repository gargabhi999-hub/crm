require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
  ssl: (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('localhost') || process.env.DATABASE_URL.includes('127.0.0.1'))
    ? false
    : { rejectUnauthorized: false }
});

pool.on('connect', (client) => {
  // Keep PostgreSQL session timezone in UTC so TIMESTAMP WITHOUT TIME ZONE matches Prisma ISO timestamps consistently
  client.query("SET TIME ZONE 'UTC'").catch(() => {});
});

pool.on('error', (err) => {
  console.warn('⚠️ Idle PostgreSQL pool client error (handled):', err.message);
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function connect() {
  try {
    await prisma.$connect();
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "encrypted_password" TEXT'
    ).catch(() => {});
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "feature_config" JSONB'
    ).catch(() => {});
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "agent_work_logs" ADD COLUMN IF NOT EXISTS "platform" TEXT'
    ).catch(() => {});
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "status" TEXT'
    ).catch(() => {});
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "call_logs" (
        "_id" TEXT NOT NULL,
        "contact_id" TEXT,
        "agent_id" TEXT NOT NULL,
        "admin_id" TEXT,
        "source" TEXT NOT NULL DEFAULT 'workflow',
        "disposition" TEXT,
        "status" TEXT,
        "remarks" TEXT,
        "called_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "call_logs_pkey" PRIMARY KEY ("_id")
      )
    `).catch(() => {});
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "call_logs_agent_id_called_at_idx" ON "call_logs"("agent_id", "called_at")').catch(() => {});
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "call_logs_admin_id_called_at_idx" ON "call_logs"("admin_id", "called_at")').catch(() => {});
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "call_logs_contact_id_idx" ON "call_logs"("contact_id")').catch(() => {});
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "call_logs_called_at_idx" ON "call_logs"("called_at")').catch(() => {});
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "whatsapp_templates" (
        "_id" TEXT NOT NULL,
        "admin_id" TEXT,
        "name" TEXT NOT NULL,
        "category" TEXT NOT NULL DEFAULT 'General',
        "content" TEXT NOT NULL,
        "is_active" BOOLEAN NOT NULL DEFAULT true,
        "created_by" TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "whatsapp_templates_pkey" PRIMARY KEY ("_id")
      )
    `).catch(() => {});
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "whatsapp_templates_admin_id_is_active_idx" ON "whatsapp_templates"("admin_id", "is_active")').catch(() => {});
    console.log("✅ Connected to PostgreSQL Database via Prisma");
    return prisma;
  } catch (err) {
    console.error("❌ Prisma Connection Error:", err.message);
    throw err;
  }
}

function getDB() {
  return prisma;
}

module.exports = {
  connect,
  prisma,
  getDB
};
