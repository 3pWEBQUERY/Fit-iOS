-- Hash des zuletzt übernommenen ADMIN_PASSWORD (siehe src/lib/auth/bootstrap-admin.ts).
ALTER TABLE "AdminUser" ADD COLUMN "envPasswordHash" TEXT;
