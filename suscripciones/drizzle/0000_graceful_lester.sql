CREATE TYPE "public"."estado_suscripcion" AS ENUM('activa', 'pendiente', 'vencida', 'cancelada');--> statement-breakpoint
CREATE TABLE "suscripciones" (
	"email" text PRIMARY KEY NOT NULL,
	"origen" text NOT NULL,
	"proveedor_ref" text,
	"evento_originador_id" integer,
	"tipo" text DEFAULT 'estandar' NOT NULL,
	"estado" "estado_suscripcion" NOT NULL,
	"vence_en" timestamp with time zone,
	"actualizada_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "webhook_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"proveedor" text NOT NULL,
	"evento_id" text NOT NULL,
	"email" text,
	"payload" jsonb NOT NULL,
	"recibido_en" timestamp with time zone DEFAULT now() NOT NULL,
	"procesado_en" timestamp with time zone,
	"error" text,
	CONSTRAINT "webhook_events_proveedor_evento_id_unique" UNIQUE("proveedor","evento_id")
);
--> statement-breakpoint
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_evento_originador_id_webhook_events_id_fk" FOREIGN KEY ("evento_originador_id") REFERENCES "public"."webhook_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "webhook_events_email_idx" ON "webhook_events" USING btree ("email");