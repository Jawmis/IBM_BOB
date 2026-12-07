-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "vendorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "storageBackend" TEXT NOT NULL DEFAULT 'LOCAL',
    "storageKey" TEXT NOT NULL,
    "rawText" TEXT,
    "proposedDataJson" TEXT,
    "approvedDataJson" TEXT,
    "provider" TEXT NOT NULL,
    "confidence" REAL,
    "confidenceBasis" TEXT,
    "reviewStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewVersion" INTEGER NOT NULL DEFAULT 0,
    "reviewedBy" TEXT,
    "reviewedAt" DATETIME,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "effectiveFrom" DATETIME,
    "effectiveTo" DATETIME,
    "agreementKey" TEXT NOT NULL DEFAULT 'primary',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Document_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "documentId" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "stage" TEXT NOT NULL DEFAULT 'UPLOADED',
    "idempotencyKey" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "resultJson" TEXT,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "availableAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" TEXT,
    "leaseExpiresAt" DATETIME,
    "heartbeatAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "completedAt" DATETIME,
    CONSTRAINT "Job_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuditRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "scopeKey" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "engineVersion" TEXT NOT NULL DEFAULT '2',
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "snapshotJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME
);

-- CreateTable
CREATE TABLE "FindingObservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "findingId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "evidenceJson" TEXT NOT NULL,
    "evidenceHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FindingObservation_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "AuditFinding" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FindingObservation_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AuditRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DisputeDraftVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "findingId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "evidenceHash" TEXT NOT NULL,
    "actorId" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DisputeDraftVersion_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "AuditFinding" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Recovery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "findingId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "actorId" TEXT NOT NULL DEFAULT 'local-user',
    "recoveredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Recovery_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "AuditFinding" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Recovery_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "actorId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "changesJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Vendor" (
    "auditRevision" INTEGER NOT NULL DEFAULT 0,
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "contactEmail" TEXT
);
INSERT INTO "new_Vendor" ("contactEmail", "id", "name") SELECT "contactEmail", "id", "name" FROM "Vendor";
DROP TABLE "Vendor";
ALTER TABLE "new_Vendor" RENAME TO "Vendor";
CREATE TABLE "new_Contract" (
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "agreementKey" TEXT NOT NULL DEFAULT 'primary',
    "version" INTEGER NOT NULL DEFAULT 1,
    "effectiveFrom" DATETIME NOT NULL DEFAULT '1970-01-01T00:00:00.000Z',
    "effectiveTo" DATETIME,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "reviewStatus" TEXT NOT NULL DEFAULT 'APPROVED',
    "approvedAt" DATETIME,
    "documentId" TEXT,
    "id" TEXT NOT NULL PRIMARY KEY,
    "vendorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "effectiveDate" DATETIME NOT NULL,
    "expiryDate" DATETIME,
    "rawText" TEXT NOT NULL,
    "extractedRulesJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Contract_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Contract_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Contract" ("createdAt", "effectiveDate", "expiryDate", "extractedRulesJson", "id", "rawText", "title", "vendorId") SELECT "createdAt", "effectiveDate", "expiryDate", "extractedRulesJson", "id", "rawText", "title", "vendorId" FROM "Contract";
DROP TABLE "Contract";
ALTER TABLE "new_Contract" RENAME TO "Contract";
CREATE INDEX "Contract_vendorId_currency_effectiveFrom_idx" ON "Contract"("vendorId", "currency", "effectiveFrom");
CREATE TABLE "new_Invoice" (
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "billingDate" DATETIME,
    "reviewStatus" TEXT NOT NULL DEFAULT 'APPROVED',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "auditWarning" TEXT,
    "documentId" TEXT,
    "sourceKey" TEXT,
    "id" TEXT NOT NULL PRIMARY KEY,
    "vendorId" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "invoiceDate" DATETIME NOT NULL,
    "billingPeriod" TEXT NOT NULL,
    "subtotalCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "rawSource" TEXT NOT NULL,
    CONSTRAINT "Invoice_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Invoice_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Invoice" ("billingPeriod", "id", "invoiceDate", "invoiceNumber", "rawSource", "status", "subtotalCents", "totalCents", "vendorId") SELECT "billingPeriod", "id", "invoiceDate", "invoiceNumber", "rawSource", "status", "subtotalCents", "totalCents", "vendorId" FROM "Invoice";
DROP TABLE "Invoice";
ALTER TABLE "new_Invoice" RENAME TO "Invoice";
CREATE INDEX "Invoice_vendorId_billingPeriod_currency_idx" ON "Invoice"("vendorId", "billingPeriod", "currency");
CREATE UNIQUE INDEX "Invoice_documentId_sourceKey_key" ON "Invoice"("documentId", "sourceKey");
CREATE TABLE "new_AuditFinding" (
    "workspaceId" TEXT NOT NULL DEFAULT 'local',
    "fingerprint" TEXT,
    "ruleKey" TEXT NOT NULL DEFAULT 'legacy',
    "evidenceHash" TEXT NOT NULL DEFAULT '',
    "evidenceStale" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'FLAGGED',
    "resolvedAt" DATETIME,
    "supersededAt" DATETIME,
    "rowVersion" INTEGER NOT NULL DEFAULT 0,
    "lastSeenRunId" TEXT,
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceId" TEXT NOT NULL,
    "lineItemId" TEXT,
    "contractId" TEXT NOT NULL,
    "ruleType" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "expectedCents" INTEGER,
    "billedCents" INTEGER,
    "overchargeCents" INTEGER NOT NULL,
    "citedClauseSection" TEXT,
    "citedClauseQuote" TEXT,
    "explanation" TEXT NOT NULL,
    "disputeDraft" TEXT,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditFinding_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AuditFinding_lineItemId_fkey" FOREIGN KEY ("lineItemId") REFERENCES "InvoiceLineItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AuditFinding_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_AuditFinding" ("billedCents", "citedClauseQuote", "citedClauseSection", "contractId", "createdAt", "disputeDraft", "expectedCents", "explanation", "id", "invoiceId", "lineItemId", "overchargeCents", "resolved", "ruleType", "severity") SELECT "billedCents", "citedClauseQuote", "citedClauseSection", "contractId", "createdAt", "disputeDraft", "expectedCents", "explanation", "id", "invoiceId", "lineItemId", "overchargeCents", "resolved", "ruleType", "severity" FROM "AuditFinding";
DROP TABLE "AuditFinding";
ALTER TABLE "new_AuditFinding" RENAME TO "AuditFinding";
CREATE UNIQUE INDEX "AuditFinding_fingerprint_key" ON "AuditFinding"("fingerprint");
CREATE INDEX "AuditFinding_workspaceId_supersededAt_status_idx" ON "AuditFinding"("workspaceId", "supersededAt", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Document_storageKey_idx" ON "Document"("storageKey");

-- CreateIndex
CREATE UNIQUE INDEX "Document_workspaceId_vendorId_kind_sha256_key" ON "Document"("workspaceId", "vendorId", "kind", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "Job_idempotencyKey_key" ON "Job"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Job_status_availableAt_idx" ON "Job"("status", "availableAt");

-- CreateIndex
CREATE INDEX "AuditRun_scopeKey_createdAt_idx" ON "AuditRun"("scopeKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FindingObservation_findingId_runId_key" ON "FindingObservation"("findingId", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "Recovery_workspaceId_reference_key" ON "Recovery"("workspaceId", "reference");

-- CreateIndex
CREATE INDEX "AuditLog_workspaceId_entityType_entityId_createdAt_idx" ON "AuditLog"("workspaceId", "entityType", "entityId", "createdAt");


