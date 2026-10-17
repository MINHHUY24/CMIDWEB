-- Optional employee information. Existing accounts remain valid and render
-- empty profile fields until an administrator or the employee supplies them.
ALTER TABLE "users"
  ADD COLUMN "work_email" TEXT,
  ADD COLUMN "employee_code" TEXT,
  ADD COLUMN "department" TEXT,
  ADD COLUMN "direct_manager" TEXT,
  ADD COLUMN "joined_at" DATE,
  ADD COLUMN "work_branch" TEXT,
  ADD COLUMN "bank_name" TEXT,
  ADD COLUMN "bank_account_number" TEXT,
  ADD COLUMN "bank_account_holder" TEXT,
  ADD COLUMN "bank_branch" TEXT;

CREATE UNIQUE INDEX "users_employee_code_key" ON "users"("employee_code");
