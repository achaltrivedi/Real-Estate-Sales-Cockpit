import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { LEAD_STAGES } from '@gsc/contracts';

// Mirrors the entities in @gsc/contracts. Contracts are the source of truth;
// this schema is the persistence detail owned by Dev B.
// After editing: `pnpm --filter @gsc/db generate` and commit the new migration (CI checks it).

export const leadStage = pgEnum('lead_stage', LEAD_STAGES);

export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  data: jsonb('data').notNull(), // full Project payload
}).enableRLS();

export const paymentPlans = pgTable('payment_plans', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id),
  data: jsonb('data').notNull(),
}).enableRLS();

export const units = pgTable(
  'units',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    code: text('code').notNull(),
    building: text('building').notNull(),
    floor: integer('floor').notNull(),
    type: text('type').notNull(),
    view: text('view').notNull(),
    areaSqft: real('area_sqft').notNull(),
    bedrooms: integer('bedrooms').notNull(),
    bathrooms: integer('bathrooms').notNull(),
    priceAed: integer('price_aed').notNull(),
    availability: text('availability').notNull(),
    paymentPlanIds: jsonb('payment_plan_ids').$type<string[]>().notNull(),
    meshId: text('mesh_id'),
    floorplanUrl: text('floorplan_url'),
  },
  (t) => [index('units_project_idx').on(t.projectId)],
).enableRLS();

export const salespeople = pgTable('salespeople', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  languages: jsonb('languages').$type<string[]>().notNull(),
  unitTypes: jsonb('unit_types').$type<string[]>().notNull(),
  available: boolean('available').notNull(),
}).enableRLS();

export const leads = pgTable(
  'leads',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    stage: leadStage('stage').notNull().default('new'),
    locale: text('locale').notNull(),
    source: text('source').notNull(),
    name: text('name'),
    phone: text('phone'),
    email: text('email'),
    consent: jsonb('consent').notNull(),
    optedOut: boolean('opted_out').notNull().default(false),
    interestedUnitIds: jsonb('interested_unit_ids').$type<string[]>().notNull(),
    qualification: jsonb('qualification').notNull(),
    assignedToId: text('assigned_to_id').references(() => salespeople.id),
    conversationId: text('conversation_id').notNull(),
    firstResponseMs: integer('first_response_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('leads_project_stage_idx').on(t.projectId, t.stage),
    index('leads_created_at_idx').on(t.createdAt),
    // Phase 2: WhatsApp inbound maps phone -> lead.
    index('leads_phone_idx').on(t.phone),
  ],
).enableRLS();

export const conversations = pgTable('conversations', {
  id: text('id').primaryKey(),
  leadId: text('lead_id')
    .notNull()
    .references(() => leads.id),
  status: text('status').notNull().default('bot'),
}).enableRLS();

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    /** Insertion order. Several messages share the same millisecond, so createdAt alone can't order them. */
    seq: serial('seq').notNull(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id),
    role: text('role').notNull(),
    channel: text('channel').notNull(),
    text: text('text').notNull(),
    quickReplies: jsonb('quick_replies'),
    /** Salesperson who wrote an 'agent' message (human takeover). */
    authorId: text('author_id').references(() => salespeople.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('messages_conversation_seq_idx').on(t.conversationId, t.seq)],
).enableRLS();

export const viewings = pgTable(
  'viewings',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id),
    unitId: text('unit_id').references(() => units.id),
    salespersonId: text('salesperson_id').references(() => salespeople.id),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    mode: text('mode').notNull(),
    status: text('status').notNull().default('booked'),
  },
  (t) => [
    index('viewings_lead_idx').on(t.leadId),
    // Agent view: "my site visits", soonest first.
    index('viewings_salesperson_starts_idx').on(t.salespersonId, t.startsAt),
  ],
).enableRLS();

/** Internal notes on a lead (sales team only, never sent to the buyer). */
export const leadNotes = pgTable(
  'lead_notes',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id),
    authorId: text('author_id').references(() => salespeople.id),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('lead_notes_lead_idx').on(t.leadId, t.createdAt)],
).enableRLS();

/**
 * Scheduled work (follow-up sequence, outbound send retries). Postgres-backed queue instead of
 * BullMQ/Redis so the free stack is just Supabase (ADR 0002). Workers claim rows with SKIP LOCKED.
 */
export const jobs = pgTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id),
    kind: text('kind').notNull(),
    /** pending | running | done | cancelled | failed */
    status: text('status').notNull().default('pending'),
    runAt: timestamp('run_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    payload: jsonb('payload').notNull(),
    lastError: text('last_error'),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('jobs_due_idx').on(t.status, t.runAt),
    index('jobs_lead_idx').on(t.leadId, t.status),
  ],
).enableRLS();
