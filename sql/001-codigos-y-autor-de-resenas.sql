-- Con STAGE=dev esto lo hace TypeORM solo. En producción se corre a mano ANTES de publicar la API que lo necesita.
-- Solo agrega columnas: la API anterior sigue funcionando con ellas. Va en un solo bloque: si algo falla, no cambia nada.
DO $$
BEGIN
  -- Los códigos de recuperar la contraseña y de verificar el correo vencen y admiten pocos intentos
  ALTER TABLE users
    ADD COLUMN "resetPasswordExpiresAt" timestamptz,
    ADD COLUMN "resetPasswordAttempts" integer NOT NULL DEFAULT 0,
    ADD COLUMN "verificationCodeExpiresAt" timestamptz,
    ADD COLUMN "verificationCodeAttempts" integer NOT NULL DEFAULT 0;

  -- Quién escribió cada reseña. Se conserva aunque esa persona salga del grupo y member_id quede vacío
  ALTER TABLE interactions
    ADD COLUMN user_id uuid,
    ADD CONSTRAINT "FK_interactions_user" FOREIGN KEY (user_id) REFERENCES users(id),
    ALTER COLUMN member_id DROP NOT NULL;

  -- Las que guarde la API anterior después de esto quedan sin user_id, y la nueva saca su autor de member_id.
  -- Si se quieren completar, este UPDATE se puede repetir solo, con la API nueva ya publicada
  UPDATE interactions SET user_id = members.user_id
  FROM members WHERE members.id = interactions.member_id AND interactions.user_id IS NULL;
END $$;

-- Comprobación: los dos números tienen que ser iguales
SELECT count(*) AS interacciones, count(user_id) AS con_autor FROM interactions;
