import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AddLeadNoteBody,
  LeadsQuery,
  PatchViewingBody,
  PaymentPlan,
  SeedFile,
  canTransition,
  endpoints,
} from './index';

describe('contracts', () => {
  it('rejects payment plans that do not sum to 100%', () => {
    const r = PaymentPlan.safeParse({
      id: 'p',
      projectId: 'x',
      name: 'n',
      nameAr: 'n',
      dldFeePercent: 4,
      milestones: [
        { label: 'a', labelAr: 'a', percent: 50, trigger: 'on_booking', monthOffset: 0 },
      ],
    });
    expect(r.success).toBe(false);
  });

  it('enforces stage transitions', () => {
    expect(canTransition('new', 'qualified')).toBe(true);
    expect(canTransition('new', 'reserved')).toBe(false);
  });

  it('covers the minimum endpoints from the plan', () => {
    const paths = Object.values(endpoints).map((e) => `${e.method} ${e.path}`);
    for (const p of [
      'POST /leads',
      'POST /conversations/:id/messages',
      'GET /projects/:id/units',
      'GET /leads',
      'PATCH /leads/:id',
      'POST /viewings',
      'POST /webhooks/whatsapp',
    ]) {
      expect(paths).toContain(p);
    }
  });

  it('marks every sales-team endpoint as staff-only and keeps the widget endpoints public', () => {
    const staff = Object.entries(endpoints)
      .filter(([, e]) => 'auth' in e && e.auth === 'staff')
      .map(([n]) => n)
      .sort();
    expect(staff).toEqual(
      [
        'addLeadNote',
        'getFunnel',
        'getLead',
        'listLeads',
        'listSalespeople',
        'listViewings',
        'patchConversation',
        'patchLead',
        'patchViewing',
        'sendAgentMessage',
      ].sort(),
    );
    for (const n of [
      'createLead',
      'sendMessage',
      'getConversation',
      'getProject',
      'listUnits',
    ] as const)
      expect('auth' in endpoints[n]).toBe(false);
  });

  it('phase 3 bodies: trims notes, needs something to patch, filters leads by agent', () => {
    expect(AddLeadNoteBody.safeParse({ text: '   ' }).success).toBe(false);
    expect(AddLeadNoteBody.parse({ text: ' call back Sunday ' }).text).toBe('call back Sunday');
    expect(PatchViewingBody.safeParse({}).success).toBe(false);
    expect(PatchViewingBody.safeParse({ status: 'no_show' }).success).toBe(true);
    expect(LeadsQuery.parse({ assignedToId: 'sp_1', source: 'whatsapp' })).toEqual({
      assignedToId: 'sp_1',
      source: 'whatsapp',
    });
    expect(LeadsQuery.safeParse({ source: 'fax' }).success).toBe(false);
  });

  it('assets/seed/project.json matches the contract', () => {
    const raw = readFileSync(new URL('../../../assets/seed/project.json', import.meta.url), 'utf8');
    const parsed = SeedFile.safeParse(JSON.parse(raw));
    if (!parsed.success) console.error(parsed.error.issues);
    expect(parsed.success).toBe(true);
  });
});
