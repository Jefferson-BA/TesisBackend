import { MigrationInterface, QueryRunner } from 'typeorm';

/** Account columns remain the API source of truth; the related ledger is atomic. */
export class UserConsents1796580000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE "user_consents" (
        "userId" integer NOT NULL,
        "document" varchar(16) NOT NULL,
        "acceptedAt" timestamptz NOT NULL,
        CONSTRAINT "PK_user_consents" PRIMARY KEY ("userId", "document"),
        CONSTRAINT "FK_user_consents_user" FOREIGN KEY ("userId")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_user_consents_document"
          CHECK ("document" IN ('terms', 'privacy'))
      )
    `);
    // Copy only evidence already recorded, retaining its exact original timestamp.
    await runner.query(`
      INSERT INTO "user_consents" ("userId", "document", "acceptedAt")
      SELECT "id", 'terms', "termsAcceptedAt" FROM "users"
        WHERE "termsAcceptedAt" IS NOT NULL
      UNION ALL
      SELECT "id", 'privacy', "privacyAcceptedAt" FROM "users"
        WHERE "privacyAcceptedAt" IS NOT NULL
    `);
    // Signup and later acceptance use the same DB transaction as the account write.
    await runner.query(`
      CREATE FUNCTION record_user_consents() RETURNS trigger
      LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
      BEGIN
        INSERT INTO "user_consents" ("userId", "document", "acceptedAt")
        SELECT NEW."id", 'terms', NEW."termsAcceptedAt"
          WHERE NEW."termsAcceptedAt" IS NOT NULL
        UNION ALL
        SELECT NEW."id", 'privacy', NEW."privacyAcceptedAt"
          WHERE NEW."privacyAcceptedAt" IS NOT NULL
        ON CONFLICT ("userId", "document") DO NOTHING;
        RETURN NEW;
      END;
      $$
    `);
    await runner.query(`
      CREATE TRIGGER "TR_users_record_consents"
      AFTER INSERT OR UPDATE OF "termsAcceptedAt", "privacyAcceptedAt" ON "users"
      FOR EACH ROW EXECUTE FUNCTION record_user_consents()
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TRIGGER "TR_users_record_consents" ON "users"');
    await runner.query('DROP FUNCTION record_user_consents()');
    await runner.query('DROP TABLE "user_consents"');
  }
}
