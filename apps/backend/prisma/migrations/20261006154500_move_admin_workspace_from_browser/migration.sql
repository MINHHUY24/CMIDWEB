CREATE TABLE "admin_workspace_state" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "data" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "admin_workspace_state_pkey" PRIMARY KEY ("id")
);
