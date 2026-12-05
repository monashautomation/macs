-- CreateTable
CREATE TABLE "clusters" (
    "id" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "secretEnc" TEXT NOT NULL DEFAULT '',
    "secretEnv" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clusters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quota_grants" (
    "id" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "maxVms" INTEGER NOT NULL DEFAULT 0,
    "maxCores" INTEGER NOT NULL DEFAULT 0,
    "maxMemoryMb" INTEGER NOT NULL DEFAULT 0,
    "maxDiskGb" INTEGER NOT NULL DEFAULT 0,
    "vmCores" INTEGER NOT NULL DEFAULT 0,
    "vmMemoryMb" INTEGER NOT NULL DEFAULT 0,
    "vmDiskGb" INTEGER NOT NULL DEFAULT 0,
    "justification" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewNote" TEXT NOT NULL DEFAULT '',
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "quota_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quota_grants_userId_clusterId_status_idx" ON "quota_grants"("userId", "clusterId", "status");

-- CreateIndex
CREATE INDEX "quota_grants_status_idx" ON "quota_grants"("status");

-- AddForeignKey
ALTER TABLE "quota_grants" ADD CONSTRAINT "quota_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quota_grants" ADD CONSTRAINT "quota_grants_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
