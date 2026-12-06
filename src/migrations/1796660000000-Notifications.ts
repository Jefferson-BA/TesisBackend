import { MigrationInterface, QueryRunner } from 'typeorm';

/** PostgreSQL is the durable event boundary for every reservation write path. */
export class Notifications1796660000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE "notifications" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "type" varchar(40) NOT NULL,
        "title" varchar(160) NOT NULL,
        "message" text NOT NULL,
        "createdAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
        "readAt" timestamptz(3),
        "resolvedAt" timestamptz(3),
        "reservationId" integer REFERENCES "reservations"("id") ON DELETE SET NULL,
        "data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "eventKey" varchar(180) NOT NULL
      )
    `);
    await runner.query(
      'CREATE UNIQUE INDEX "UQ_notifications_event_key" ON "notifications" ("eventKey")',
    );
    await runner.query(
      'CREATE INDEX "IDX_notifications_user_created" ON "notifications" ("userId", "createdAt", "id") WHERE "resolvedAt" IS NULL',
    );
    await runner.query(
      'CREATE INDEX "IDX_notifications_unread" ON "notifications" ("userId") WHERE "readAt" IS NULL AND "resolvedAt" IS NULL',
    );
    await runner.query(
      'CREATE INDEX "IDX_notifications_reservation" ON "notifications" ("reservationId") WHERE "reservationId" IS NOT NULL',
    );
    await runner.query(
      'ALTER TABLE "reservations" ADD COLUMN "notificationRevision" integer NOT NULL DEFAULT 0',
    );

    // Match ECMAScript String.trim(), including Unicode whitespace. Field order
    // matches profileStatus; values themselves never enter notification payloads.
    const whitespace =
      '\\0009\\000A\\000B\\000C\\000D\\0020\\00A0\\1680\\2000\\2001\\2002\\2003\\2004\\2005\\2006\\2007\\2008\\2009\\200A\\2028\\2029\\202F\\205F\\3000\\FEFF';
    await runner.query(`
      CREATE FUNCTION notification_missing_profile_fields(
        profile_name text, profile_email text, profile_phone text, profile_address text
      ) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
        SELECT COALESCE(array_agg(field ORDER BY ordinal), ARRAY[]::text[])
        FROM (VALUES (1, 'name', profile_name), (2, 'email', profile_email),
          (3, 'phone', profile_phone), (4, 'address', profile_address))
          AS fields(ordinal, field, value)
        WHERE btrim(COALESCE(value, ''), U&'${whitespace}') = ''
      $$
    `);
    await runner.query(`
      CREATE FUNCTION notifications_sync_profile(target_user integer, missing text[])
      RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
      BEGIN
        IF cardinality(missing) > 0 THEN
          INSERT INTO notifications ("userId", type, title, message, data, "eventKey")
          VALUES (target_user, 'profile_incomplete', 'Completa tu perfil',
            'Completa los datos pendientes de tu perfil.',
            jsonb_build_object('missingProfileFields', to_jsonb(missing)),
            'profile:' || target_user)
          ON CONFLICT ("eventKey") DO UPDATE SET
            data = EXCLUDED.data,
            "readAt" = CASE WHEN notifications."resolvedAt" IS NOT NULL
              THEN NULL ELSE notifications."readAt" END,
            "resolvedAt" = NULL
          WHERE notifications.data IS DISTINCT FROM EXCLUDED.data
            OR notifications."resolvedAt" IS NOT NULL;
        ELSE
          UPDATE notifications SET "resolvedAt" = clock_timestamp(),
            "readAt" = COALESCE("readAt", clock_timestamp())
          WHERE "userId" = target_user AND type = 'profile_incomplete'
            AND "resolvedAt" IS NULL;
        END IF;
      END;
      $$
    `);
    await runner.query(`
      CREATE FUNCTION notifications_user_event() RETURNS trigger
      LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          INSERT INTO notifications ("userId", type, title, message, "eventKey")
          VALUES (NEW.id, 'welcome', 'Bienvenido',
            'Tu cuenta esta lista. Gracias por registrarte.', 'welcome:' || NEW.id)
          ON CONFLICT ("eventKey") DO NOTHING;
        END IF;
        IF NEW."isActive" AND NEW."deletedAt" IS NULL THEN
          PERFORM notifications_sync_profile(NEW.id, notification_missing_profile_fields(
            NEW.name, NEW.email, NEW.phone, NEW.address));
        ELSE
          PERFORM notifications_sync_profile(NEW.id, ARRAY[]::text[]);
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await runner.query(`
      CREATE TRIGGER "TR_users_notifications"
      AFTER INSERT OR UPDATE OF name, email, phone, address, "isActive", "deletedAt" ON users
      FOR EACH ROW EXECUTE FUNCTION notifications_user_event()
    `);
    // Existing incomplete accounts get one actionable reminder, never a welcome.
    await runner.query(`
      SELECT notifications_sync_profile(id, notification_missing_profile_fields(name, email, phone, address))
      FROM users WHERE "isActive" AND "deletedAt" IS NULL
    `);

    await runner.query(`
      CREATE FUNCTION notifications_reservation_revision() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          NEW."notificationRevision" := 0;
        ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
          NEW."notificationRevision" := OLD."notificationRevision" + 1;
        ELSE
          NEW."notificationRevision" := OLD."notificationRevision";
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await runner.query(`
      CREATE FUNCTION notifications_reservation_event() RETURNS trigger
      LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
      DECLARE previous_status text; event_type text; event_title text; event_message text;
      BEGIN
        IF TG_OP = 'UPDATE' THEN
          IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
          previous_status := OLD.status::text;
          event_type := 'reservation_status_changed';
        ELSE
          previous_status := NULL;
          event_type := 'reservation_created';
        END IF;
        CASE NEW.status::text
          WHEN 'pending_review' THEN
            event_title := 'Reserva pendiente de revision';
            event_message := 'Recibimos tu reserva y esta pendiente de revision.';
          WHEN 'approved' THEN
            event_title := 'Reserva aprobada';
            event_message := 'Tu reserva fue aprobada. Ya puedes realizar el pago.';
          WHEN 'fully_paid' THEN
            event_title := 'Reserva pagada';
            event_message := 'El pago de tu reserva fue confirmado.';
          WHEN 'completed' THEN
            event_title := 'Reserva completada';
            event_message := 'Tu reserva fue marcada como completada.';
          WHEN 'cancelled' THEN
            event_title := 'Reserva cancelada';
            event_message := 'Tu reserva fue cancelada.';
          ELSE RETURN NEW;
        END CASE;
        INSERT INTO notifications ("userId", type, title, message, "reservationId", data, "eventKey")
        VALUES (NEW."userId", event_type, event_title, event_message, NEW.id,
          jsonb_build_object('previousStatus', previous_status, 'newStatus', NEW.status::text),
          'reservation:' || NEW.id || ':' || NEW."notificationRevision")
        ON CONFLICT ("eventKey") DO NOTHING;
        RETURN NEW;
      END;
      $$
    `);
    await runner.query(`
      CREATE TRIGGER "TR_reservations_notification_revision"
      BEFORE INSERT OR UPDATE OF status, "notificationRevision" ON reservations
      FOR EACH ROW EXECUTE FUNCTION notifications_reservation_revision()
    `);
    await runner.query(`
      CREATE TRIGGER "TR_reservations_notifications"
      AFTER INSERT OR UPDATE OF status ON reservations
      FOR EACH ROW EXECUTE FUNCTION notifications_reservation_event()
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      'DROP TRIGGER "TR_reservations_notifications" ON reservations',
    );
    await runner.query(
      'DROP TRIGGER "TR_reservations_notification_revision" ON reservations',
    );
    await runner.query('DROP TRIGGER "TR_users_notifications" ON users');
    await runner.query('DROP FUNCTION notifications_reservation_event()');
    await runner.query('DROP FUNCTION notifications_reservation_revision()');
    await runner.query('DROP FUNCTION notifications_user_event()');
    await runner.query(
      'DROP FUNCTION notifications_sync_profile(integer, text[])',
    );
    await runner.query(
      'DROP FUNCTION notification_missing_profile_fields(text, text, text, text)',
    );
    await runner.query(
      'ALTER TABLE reservations DROP COLUMN "notificationRevision"',
    );
    await runner.query('DROP TABLE notifications');
  }
}
