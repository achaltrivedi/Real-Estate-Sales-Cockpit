import { z } from 'zod';
import { Id, IsoDateTime, Locale } from './common';
import {
  Availability,
  Conversation,
  ConversationStatus,
  Lead,
  LeadNote,
  LeadSource,
  Message,
  PaymentPlan,
  Project,
  Qualification,
  Salesperson,
  Unit,
  UnitType,
  UnitView,
  Viewing,
  ViewingMode,
  ViewingStatus,
} from './entities';
import { FUNNEL_BUCKETS, LeadStage } from './stages';

// ---------- Request / response bodies ----------
export const CreateLeadBody = z.object({
  projectId: Id,
  locale: Locale,
  name: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  unitId: Id.optional(),
  consent: z.literal(true, { errorMap: () => ({ message: 'Consent is required' }) }),
  consentText: z.string(),
});
export type CreateLeadBody = z.infer<typeof CreateLeadBody>;
export const CreateLeadResponse = z.object({ lead: Lead, conversation: Conversation });

export const SendMessageBody = z.object({
  text: z.string().min(1).max(2000),
  quickReplyId: z.string().optional(),
});
export type SendMessageBody = z.infer<typeof SendMessageBody>;
export const SendMessageResponse = z.object({
  /** The buyer message + every reply produced (instant reply). */
  messages: z.array(Message),
  qualification: Qualification,
  status: ConversationStatus,
});
export type SendMessageResponse = z.infer<typeof SendMessageResponse>;

export const UnitsQuery = z.object({
  type: UnitType.optional(),
  view: UnitView.optional(),
  availability: Availability.optional(),
  minPrice: z.coerce.number().optional(),
  maxPrice: z.coerce.number().optional(),
  minFloor: z.coerce.number().optional(),
  maxFloor: z.coerce.number().optional(),
});
export type UnitsQuery = z.infer<typeof UnitsQuery>;
export const UnitsResponse = z.object({ units: z.array(Unit) });

export const ProjectResponse = z.object({ project: Project, paymentPlans: z.array(PaymentPlan) });

export const LeadsQuery = z.object({
  stage: LeadStage.optional(),
  projectId: Id.optional(),
  /** "My leads" in the agent view. */
  assignedToId: Id.optional(),
  source: LeadSource.optional(),
});
export type LeadsQuery = z.infer<typeof LeadsQuery>;
export const LeadsResponse = z.object({ leads: z.array(Lead) });

export const PatchLeadBody = z.object({
  stage: LeadStage.optional(),
  assignedToId: Id.optional(),
  name: z.string().optional(),
});
export type PatchLeadBody = z.infer<typeof PatchLeadBody>;

export const CreateViewingBody = z.object({
  leadId: Id,
  unitId: Id.optional(),
  startsAt: z.string().datetime({ offset: true }),
  mode: ViewingMode,
});
export type CreateViewingBody = z.infer<typeof CreateViewingBody>;

export const FunnelResponse = z.object({
  buckets: z.array(z.object({ bucket: z.enum(FUNNEL_BUCKETS), count: z.number().int() })),
  medianFirstResponseMs: z.number().int().nullable(),
});
export type FunnelResponse = z.infer<typeof FunnelResponse>;

// ---------- Sales view / agent view (Phase 3) ----------
export const SalespeopleResponse = z.object({ salespeople: z.array(Salesperson) });

/** Everything the lead page needs in one round trip. */
export const LeadDetailResponse = z.object({
  lead: Lead,
  conversation: Conversation,
  viewings: z.array(Viewing),
  notes: z.array(LeadNote),
});
export type LeadDetailResponse = z.infer<typeof LeadDetailResponse>;

export const AddLeadNoteBody = z.object({
  text: z.string().trim().min(1).max(2000),
  authorId: Id.optional(),
});
export type AddLeadNoteBody = z.infer<typeof AddLeadNoteBody>;

export const ViewingsQuery = z.object({
  salespersonId: Id.optional(),
  status: ViewingStatus.optional(),
  leadId: Id.optional(),
  /** Inclusive lower bound on startsAt. */
  from: z.string().datetime({ offset: true }).optional(),
  /** Exclusive upper bound on startsAt. */
  to: z.string().datetime({ offset: true }).optional(),
});
export type ViewingsQuery = z.infer<typeof ViewingsQuery>;
export const ViewingsResponse = z.object({ viewings: z.array(Viewing) });

/** Mark a site visit done / no-show / cancelled, or reschedule it. */
export const PatchViewingBody = z
  .object({
    status: ViewingStatus.optional(),
    startsAt: z.string().datetime({ offset: true }).optional(),
  })
  .refine((b) => b.status !== undefined || b.startsAt !== undefined, {
    message: 'Nothing to update',
  });
export type PatchViewingBody = z.infer<typeof PatchViewingBody>;

/** A salesperson writes to the buyer (human takeover: the bot goes quiet). */
export const AgentMessageBody = z.object({
  text: z.string().trim().min(1).max(2000),
  authorId: Id.optional(),
});
export type AgentMessageBody = z.infer<typeof AgentMessageBody>;
export const AgentMessageResponse = z.object({
  message: Message,
  status: ConversationStatus,
  /** web = waits in the widget conversation; retry_queued = WhatsApp send failed and will be retried. */
  delivery: z.enum(['web', 'whatsapp', 'retry_queued']),
});
export type AgentMessageResponse = z.infer<typeof AgentMessageResponse>;

/** human = take over from the bot, bot = hand back, closed = done. */
export const PatchConversationBody = z.object({ status: ConversationStatus });
export type PatchConversationBody = z.infer<typeof PatchConversationBody>;

/**
 * Server-sent event on `GET /events/stream` (staff only, `text/event-stream`). Deliberately thin:
 * it says *what* changed so the dashboard refetches through the typed endpoints above.
 */
export const LiveEvent = z.object({
  type: z.enum([
    'lead.created',
    'lead.updated',
    'message.created',
    'conversation.updated',
    'viewing.changed',
    'note.created',
  ]),
  /** Id of the lead, conversation, viewing or note that changed. */
  id: Id,
  at: IsoDateTime,
});
export type LiveEvent = z.infer<typeof LiveEvent>;
export const LIVE_STREAM_PATH = '/events/stream';

/** Minimal WhatsApp Cloud API webhook envelope. Dev B owns the full parsing in packages/messaging. */
export const WhatsAppWebhookBody = z.object({ object: z.string(), entry: z.array(z.unknown()) });

export const ApiError = z.object({ error: z.string(), details: z.unknown().optional() });

// ---------- Endpoint registry: drives the client, the server routes and OpenAPI ----------
type Method = 'GET' | 'POST' | 'PATCH';
interface EndpointDef {
  method: Method;
  path: string;
  summary: string;
  /**
   * 'staff' = sales team only (lead PII). The API requires `Authorization: Bearer <STAFF_API_TOKEN>`
   * when that env var is set; the dashboard sends it server-side. Unmarked endpoints are public (widget).
   */
  auth?: 'staff';
  body?: z.ZodTypeAny;
  query?: z.ZodTypeAny;
  response: z.ZodTypeAny;
}
const ep = <T extends EndpointDef>(e: T) => e;

export const endpoints = {
  getProject: ep({
    method: 'GET',
    path: '/projects/:id',
    summary: 'Project + payment plans',
    response: ProjectResponse,
  }),
  listUnits: ep({
    method: 'GET',
    path: '/projects/:id/units',
    summary: 'Filterable unit inventory',
    query: UnitsQuery,
    response: UnitsResponse,
  }),
  createLead: ep({
    method: 'POST',
    path: '/leads',
    summary: 'Create lead from the chat widget; conversation contains the instant reply',
    body: CreateLeadBody,
    response: CreateLeadResponse,
  }),
  listLeads: ep({
    method: 'GET',
    path: '/leads',
    summary: 'Leads for the dashboard',
    auth: 'staff',
    query: LeadsQuery,
    response: LeadsResponse,
  }),
  patchLead: ep({
    method: 'PATCH',
    path: '/leads/:id',
    summary: 'Update stage / assignment',
    auth: 'staff',
    body: PatchLeadBody,
    response: Lead,
  }),
  getConversation: ep({
    method: 'GET',
    path: '/conversations/:id',
    summary: 'Full conversation',
    response: Conversation,
  }),
  sendMessage: ep({
    method: 'POST',
    path: '/conversations/:id/messages',
    summary: 'Buyer message -> qualifier replies',
    body: SendMessageBody,
    response: SendMessageResponse,
  }),
  requestHandoff: ep({
    method: 'POST',
    path: '/conversations/:id/handoff',
    summary: 'Hand the conversation to a human',
    response: Conversation,
  }),
  createViewing: ep({
    method: 'POST',
    path: '/viewings',
    summary: 'Book a viewing',
    body: CreateViewingBody,
    response: Viewing,
  }),
  getFunnel: ep({
    method: 'GET',
    path: '/metrics/funnel',
    summary: 'Funnel counts + response-time metric',
    auth: 'staff',
    response: FunnelResponse,
  }),
  listSalespeople: ep({
    method: 'GET',
    path: '/salespeople',
    summary: 'Sales team (agent picker)',
    auth: 'staff',
    response: SalespeopleResponse,
  }),
  getLead: ep({
    method: 'GET',
    path: '/leads/:id',
    summary: 'Lead with conversation, viewings and notes',
    auth: 'staff',
    response: LeadDetailResponse,
  }),
  addLeadNote: ep({
    method: 'POST',
    path: '/leads/:id/notes',
    summary: 'Internal note on a lead',
    auth: 'staff',
    body: AddLeadNoteBody,
    response: LeadNote,
  }),
  listViewings: ep({
    method: 'GET',
    path: '/viewings',
    summary: 'Site visits, soonest first',
    auth: 'staff',
    query: ViewingsQuery,
    response: ViewingsResponse,
  }),
  patchViewing: ep({
    method: 'PATCH',
    path: '/viewings/:id',
    summary: 'Mark a site visit done / no-show / cancelled, or reschedule',
    auth: 'staff',
    body: PatchViewingBody,
    response: Viewing,
  }),
  sendAgentMessage: ep({
    method: 'POST',
    path: '/conversations/:id/agent-messages',
    summary: 'Salesperson reply (takes the conversation over from the bot)',
    auth: 'staff',
    body: AgentMessageBody,
    response: AgentMessageResponse,
  }),
  patchConversation: ep({
    method: 'PATCH',
    path: '/conversations/:id',
    summary: 'Take over / hand back to the bot / close',
    auth: 'staff',
    body: PatchConversationBody,
    response: Conversation,
  }),
  whatsappWebhook: ep({
    method: 'POST',
    path: '/webhooks/whatsapp',
    summary: 'WhatsApp Cloud API inbound',
    body: WhatsAppWebhookBody,
    response: z.object({ ok: z.literal(true) }),
  }),
} as const;

export type Endpoints = typeof endpoints;
export type EndpointName = keyof Endpoints;
export type BodyOf<N extends EndpointName> = Endpoints[N] extends {
  body: infer B extends z.ZodTypeAny;
}
  ? z.infer<B>
  : never;
export type QueryOf<N extends EndpointName> = Endpoints[N] extends {
  query: infer Q extends z.ZodTypeAny;
}
  ? z.input<Q>
  : never;
export type ResponseOf<N extends EndpointName> = z.infer<Endpoints[N]['response']>;
