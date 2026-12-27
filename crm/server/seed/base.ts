/** What every new installation starts with. */
import type { ProfilePerms } from '../../shared/types.ts';
import { db, now } from '../db/index.ts';
import { seedModules } from '../meta/service.ts';
import { CURRENCIES } from '../meta/standard.ts';

const all = { read: true, create: true, edit: true, delete: true, import: true, export: true };
const PROFILES: [string, string, ProfilePerms][] = [
  ['Administrator', 'Full access to everything, including settings.', { modules: { '*': all }, fields: {}, admin: { setup: true } }],
  ['Manager', 'Works with every record, imports and exports, and builds shared reports.', { modules: { '*': all }, fields: {}, admin: { reports: true, massEmail: true, bulk: true, data: true } }],
  ['Standard', 'Everyday sales and support work. Cannot import, export or delete.', { modules: { '*': { read: true, create: true, edit: true, delete: false, import: false, export: false }, tasks: all, meetings: all, calls: all }, fields: {}, admin: { bulk: true } }],
  ['Read only', 'Can look, but not change anything.', { modules: { '*': { read: true, create: false, edit: false, delete: false, import: false, export: false } }, fields: {}, admin: {} }],
];
const s = (...rules: any[]) => ({ logic: 'and', rules });
const sum = (field: string) => ({ fn: 'sum', field });
const count = { fn: 'count' };

/** [folder, name, description, module, definition] */
const REPORTS: [string, string, string, string, any][] = [
  ['Sales', 'Pipeline by stage', 'Open deals and their value at each stage', 'deals', { type: 'summary', groups: [{ field: 'stage' }], metrics: [count, sum('amount'), sum('expected_revenue')], filter: s({ field: 'closed_at', op: 'empty' }), chart: 'bar' }],
  ['Sales', 'Sales by month', 'Won revenue this year', 'deals', { type: 'summary', groups: [{ field: 'close_date', by: 'month' }], metrics: [sum('amount'), count], filter: s({ field: 'stage', op: 'any', value: ['Won'] }, { field: 'close_date', op: 'relative', value: 'this_year' }), chart: 'column' }],
  ['Sales', 'Sales by person', 'Who won what this year', 'deals', { type: 'summary', groups: [{ field: 'owner_id' }], metrics: [sum('amount'), count, { fn: 'avg', field: 'amount' }], filter: s({ field: 'stage', op: 'any', value: ['Won'] }, { field: 'close_date', op: 'relative', value: 'this_year' }), order: 'value', chart: 'bar' }],
  ['Sales', 'Deals closing this month', 'Everything expected to close before month end', 'deals', { type: 'list', columns: ['name', 'account_id', 'amount', 'stage', 'close_date', 'owner_id', 'next_step'], filter: s({ field: 'close_date', op: 'relative', value: 'this_month' }, { field: 'closed_at', op: 'empty' }), sort: [{ field: 'close_date', dir: 'asc' }] }],
  ['Sales', 'Why we lose deals', 'Lost deals by reason', 'deals', { type: 'summary', groups: [{ field: 'lost_reason' }], metrics: [count, sum('amount')], filter: s({ field: 'stage', op: 'any', value: ['Lost'] }), order: 'value', chart: 'bar' }],
  ['Sales', 'Deals by source', 'Which channels bring the most won revenue', 'deals', { type: 'summary', groups: [{ field: 'source' }], pivot: { field: 'stage' }, metrics: [sum('amount')], chart: 'stacked' }],
  ['Sales', 'Quiet deals', 'Open deals with no activity for two weeks', 'deals', { type: 'list', columns: ['name', 'account_id', 'amount', 'stage', 'last_activity_at', 'owner_id'], filter: { logic: 'and', rules: [{ field: 'closed_at', op: 'empty' }, { logic: 'or', rules: [{ field: 'last_activity_at', op: 'older_n', value: 14 }, { field: 'last_activity_at', op: 'empty' }] }] }, sort: [{ field: 'amount', dir: 'desc' }] }],
  ['Leads', 'Leads by source', 'Where this year’s leads come from', 'leads', { type: 'summary', groups: [{ field: 'source' }], metrics: [count], filter: s({ field: 'created_at', op: 'relative', value: 'this_year' }), order: 'value', chart: 'bar' }],
  ['Leads', 'Leads by status', 'How far leads have been worked', 'leads', { type: 'summary', groups: [{ field: 'status' }], metrics: [count], chart: 'donut' }],
  ['Leads', 'New leads by month', 'Lead volume over time', 'leads', { type: 'summary', groups: [{ field: 'created_at', by: 'month' }], metrics: [count], filter: s({ field: 'created_at', op: 'relative', value: 'this_year' }), chart: 'line' }],
  ['Leads', 'Leads by person and status', 'Workload across the team', 'leads', { type: 'summary', groups: [{ field: 'owner_id' }], pivot: { field: 'status' }, metrics: [count], chart: 'stacked' }],
  ['Leads', 'Converted leads', 'Leads that became customers', 'leads', { type: 'list', columns: ['name', 'company', 'source', 'converted_at', 'owner_id'], filter: s({ field: 'converted_at', op: 'not_empty' }), sort: [{ field: 'converted_at', dir: 'desc' }] }],
  ['Customers', 'Companies by industry', 'Your customer mix', 'accounts', { type: 'summary', groups: [{ field: 'industry' }], metrics: [count], order: 'value', chart: 'bar' }],
  ['Customers', 'Companies without deals', 'Accounts nobody has sold to yet', 'accounts', { type: 'list', columns: ['name', 'type', 'industry', 'phone', 'owner_id', 'last_activity_at'], related: { module: 'deals', field: 'account_id', has: false }, sort: [{ field: 'name', dir: 'asc' }] }],
  ['Customers', 'Contacts by company', 'Your address book, grouped', 'contacts', { type: 'summary', groups: [{ field: 'account_id' }], metrics: [count], order: 'value', limit: 50 }],
  ['Activities', 'Overdue tasks', 'Tasks past their due date', 'tasks', { type: 'list', columns: ['name', 'due_date', 'priority', 'related', 'owner_id'], filter: s({ field: 'due_date', op: 'relative', value: 'overdue' }, { field: 'status', op: 'none', value: ['Completed'] }), sort: [{ field: 'due_date', dir: 'asc' }] }],
  ['Activities', 'Calls by person and outcome', 'Calls made this month', 'calls', { type: 'summary', groups: [{ field: 'owner_id' }], pivot: { field: 'outcome' }, metrics: [count], filter: s({ field: 'start_at', op: 'relative', value: 'this_month' }), chart: 'stacked' }],
  ['Activities', 'Meetings by week', 'Meetings held over the year', 'meetings', { type: 'summary', groups: [{ field: 'start_at', by: 'week' }], metrics: [count], filter: s({ field: 'start_at', op: 'relative', value: 'this_year' }), chart: 'column' }],
  ['Billing', 'Unpaid invoices', 'Money still to come in', 'invoices', { type: 'list', columns: ['number', 'name', 'account_id', 'total', 'balance', 'due_date', 'status'], filter: s({ field: 'status', op: 'any', value: ['Sent', 'Part paid', 'Overdue'] }), sort: [{ field: 'due_date', dir: 'asc' }] }],
  ['Billing', 'Invoiced by month', 'Billing over the year', 'invoices', { type: 'summary', groups: [{ field: 'invoice_date', by: 'month' }], metrics: [sum('total'), sum('balance')], filter: s({ field: 'status', op: 'none', value: ['Draft', 'Cancelled'] }, { field: 'invoice_date', op: 'relative', value: 'this_year' }), chart: 'column' }],
  ['Billing', 'Quotes by status', 'How quotes are doing', 'quotes', { type: 'summary', groups: [{ field: 'status' }], metrics: [count, sum('total')], chart: 'bar' }],
  ['Billing', 'Low stock', 'Products at or under their reorder level', 'products', { type: 'list', columns: ['name', 'code', 'qty_in_stock', 'reorder_level', 'vendor_id'], filter: s({ field: 'track_stock', op: 'true' }, { field: 'qty_in_stock', op: 'lte', value: 10 }), sort: [{ field: 'qty_in_stock', dir: 'asc' }] }],
  ['Support', 'Open cases by priority', 'What the support team is facing', 'cases', { type: 'summary', groups: [{ field: 'priority' }], pivot: { field: 'status' }, metrics: [count], filter: s({ field: 'status', op: 'none', value: ['Closed'] }), chart: 'stacked' }],
  ['Support', 'Cases by month', 'Case volume over time', 'cases', { type: 'summary', groups: [{ field: 'created_at', by: 'month' }], metrics: [count], filter: s({ field: 'created_at', op: 'relative', value: 'this_year' }), chart: 'column' }],
  ['Marketing', 'Campaign results', 'Budget against what campaigns cost', 'campaigns', { type: 'list', columns: ['name', 'type', 'status', 'budget', 'actual_cost', 'expected_revenue', 'start_date'], sort: [{ field: 'start_date', dir: 'desc' }] }],
];

let n = 0;
const w = (title: string, size: string, type: string, x: any = {}) => ({ id: `w${++n}`, title, size, type, ...x });
const won = s({ field: 'stage', op: 'any', value: ['Won'] });
const open = s({ field: 'closed_at', op: 'empty' });
const DASHBOARDS: [string, any[]][] = [
  ['Sales overview', [
    w('Won this month', 's', 'kpi', { module: 'deals', metric: sum('amount'), filter: won, dateField: 'close_date', period: 'this_month', compare: true }),
    w('Open pipeline', 's', 'kpi', { module: 'deals', metric: sum('amount'), filter: open }),
    w('New leads this month', 's', 'kpi', { module: 'leads', metric: count, dateField: 'created_at', period: 'this_month', compare: true }),
    w('Average won deal', 's', 'kpi', { module: 'deals', metric: { fn: 'avg', field: 'amount' }, filter: won, dateField: 'close_date', period: 'this_year' }),
    w('Won revenue by month', 'f', 'chart', { module: 'deals', chart: 'column', dateField: 'close_date', period: 'this_year', def: { type: 'summary', groups: [{ field: 'close_date', by: 'month' }], metrics: [sum('amount')], filter: won } }),
    w('Pipeline by stage', 'm', 'chart', { module: 'deals', chart: 'bar', def: { type: 'summary', groups: [{ field: 'stage' }], metrics: [sum('amount')], filter: open } }),
    w('From first contact to won', 'm', 'funnel', { period: 'this_year' }),
    w('Top sellers this quarter', 'm', 'leaderboard', { module: 'deals', metric: sum('amount'), filter: won, dateField: 'close_date', period: 'this_quarter' }),
    w('Days spent in each stage', 'm', 'stage_time'),
    w('Forecast this month', 'f', 'forecast'),
  ]],
  ['Leads and marketing', [
    w('New leads this week', 's', 'kpi', { module: 'leads', metric: count, dateField: 'created_at', period: 'this_week', compare: true }),
    w('Hot leads', 's', 'kpi', { module: 'leads', metric: count, filter: s({ field: 'rating', op: 'any', value: ['Hot'] }) }),
    w('Not contacted yet', 's', 'kpi', { module: 'leads', metric: count, filter: s({ field: 'status', op: 'any', value: ['New'] }) }),
    w('Converted this month', 's', 'kpi', { module: 'leads', metric: count, dateField: 'converted_at', period: 'this_month', compare: true }),
    w('Lead volume, with anything unusual marked', 'f', 'trend', { module: 'leads', dateField: 'created_at' }),
    w('Leads by source', 'm', 'chart', { module: 'leads', chart: 'bar', dateField: 'created_at', period: 'this_year', def: { type: 'summary', groups: [{ field: 'source' }], metrics: [count], order: 'value' } }),
    w('Leads by status', 'm', 'chart', { module: 'leads', chart: 'donut', def: { type: 'summary', groups: [{ field: 'status' }], metrics: [count] } }),
    w('Leads that become customers, by month created', 'f', 'cohort'),
  ]],
  ['Team activity', [
    w('Activity this week', 'f', 'activity', { period: 'this_week' }),
    w('Win rate and deal size', 'm', 'quadrant'),
    w('Calls by outcome this month', 'm', 'chart', { module: 'calls', chart: 'bar', dateField: 'start_at', period: 'this_month', def: { type: 'summary', groups: [{ field: 'outcome' }], metrics: [count], order: 'value' } }),
    w('Overdue tasks', 'm', 'table', { module: 'tasks', def: { type: 'list', columns: ['name', 'due_date', 'owner_id'], filter: s({ field: 'due_date', op: 'relative', value: 'overdue' }, { field: 'status', op: 'none', value: ['Completed'] }), sort: [{ field: 'due_date', dir: 'asc' }] } }),
  ]],
  ['Billing and support', [
    w('Invoiced this month', 's', 'kpi', { module: 'invoices', metric: sum('total'), filter: s({ field: 'status', op: 'none', value: ['Draft', 'Cancelled'] }), dateField: 'invoice_date', period: 'this_month', compare: true }),
    w('Still to be paid', 's', 'kpi', { module: 'invoices', metric: sum('balance'), filter: s({ field: 'status', op: 'any', value: ['Sent', 'Part paid', 'Overdue'] }) }),
    w('Open cases', 's', 'kpi', { module: 'cases', metric: count, filter: s({ field: 'status', op: 'none', value: ['Closed'] }) }),
    w('Cases opened this week', 's', 'kpi', { module: 'cases', metric: count, dateField: 'created_at', period: 'this_week', compare: true }),
    w('Invoiced by month', 'f', 'chart', { module: 'invoices', chart: 'column', dateField: 'invoice_date', period: 'this_year', def: { type: 'summary', groups: [{ field: 'invoice_date', by: 'month' }], metrics: [sum('total')], filter: s({ field: 'status', op: 'none', value: ['Draft', 'Cancelled'] }) } }),
    w('Best-selling products', 'm', 'top_products', { period: 'this_year' }),
    w('Cases by status', 'm', 'chart', { module: 'cases', chart: 'donut', def: { type: 'summary', groups: [{ field: 'status' }], metrics: [count] } }),
  ]],
];

const p = (...x: string[]) => x.map((t) => `<p>${t}</p>`).join('');
const TEMPLATES: [string, string | null, string, string, string][] = [
  ['Introduction', null, 'Sales', 'Hello from {{company.name}}', p('Hi {{first_name|there}},', 'I’m {{user.name}} from {{company.name}}. I would love to learn how you handle things today and see whether we can help.', 'Would you have 15 minutes this week?') + '{{user.signature}}'],
  ['Follow up', null, 'Sales', 'Following up', p('Hi {{first_name|there}},', 'I wanted to check in after my last message. Is this still on your list?', 'If now is not a good time, just tell me when to come back to you.') + '{{user.signature}}'],
  ['Meeting recap', null, 'Sales', 'Thanks for your time', p('Hi {{first_name|there}},', 'Thank you for the conversation. Here is what we agreed:', '• …', 'I will be in touch about the next steps.') + '{{user.signature}}'],
  ['Send a quote', 'quotes', 'Billing', 'Quote {{number}} from {{company.name}}', p('Hi {{contact_id.first_name|there}},', 'Please find quote {{number}} for {{total}} attached. It is valid until {{valid_until}}.', 'You can view and accept it online: {{document_link}}') + '{{user.signature}}'],
  ['Send an invoice', 'invoices', 'Billing', 'Invoice {{number}} from {{company.name}}', p('Hi {{contact_id.first_name|there}},', 'Please find invoice {{number}} for {{total}} attached. Payment is due by {{due_date}}.', 'You can also view it online: {{document_link}}') + '{{user.signature}}'],
  ['Payment reminder', 'invoices', 'Billing', 'Reminder: invoice {{number}}', p('Hi {{contact_id.first_name|there}},', 'Our records show {{balance}} still open on invoice {{number}}, which was due on {{due_date}}. If you have already paid, thank you, and please ignore this message.') + '{{user.signature}}'],
  ['Case received', 'cases', 'Support', 'We received your request {{number}}', p('Hello,', 'Thank you for getting in touch. Your request “{{name}}” is registered as {{number}} and we are looking into it.') + '{{user.signature}}'],
  ['Thank you for your enquiry', 'leads', 'Marketing', 'Thank you, {{first_name|there}}', p('Hi {{first_name|there}},', 'Thank you for contacting {{company.name}}. {{owner.name}} will get back to you shortly.')],
];

export function seedBase(o: { currency: string; privateRecords: boolean; hidden: string[] }): { adminProfile: number; topRole: number } {
  seedModules();
  const adminProfile = PROFILES.map(([name, description, perms], i) => db.insert('profiles', { name, description, system: i === 0 ? 1 : 0, perms: JSON.stringify(perms) }))[0];
  const topRole = db.insert('roles', { name: 'Owner / Director', parent_id: null });
  const mgr = db.insert('roles', { name: 'Manager', parent_id: topRole });
  db.insert('roles', { name: 'Team member', parent_id: mgr });
  for (const [code, name, symbol] of CURRENCIES) db.insert('currencies', { code, name, symbol, rate: 1, active: code === o.currency });
  if (o.privateRecords) db.run("UPDATE modules SET sharing = 'private' WHERE key IN ('leads', 'contacts', 'accounts', 'deals', 'tasks', 'meetings', 'calls', 'quotes', 'sales_orders', 'invoices', 'cases')");
  for (const k of o.hidden) db.run('UPDATE modules SET hidden = 1 WHERE key = ?', [k]);
  const at = now();
  for (const [folder, name, description, module, def] of REPORTS) db.insert('reports', { folder, name, description, module, def: JSON.stringify(def), shared: 1, system: 1, created_at: at });
  DASHBOARDS.forEach(([name, widgets], position) => db.insert('dashboards', { name, shared: 1, system: 1, widgets: JSON.stringify(widgets), position, created_at: at }));
  for (const [name, module, folder, subject, body] of TEMPLATES) db.insert('email_templates', { name, module, folder, subject, body, shared: 1, created_at: at });
  db.insert('scoring_rules', { module: 'leads', name: 'Lead score', active: 1, rules: JSON.stringify([{ filter: s({ field: 'email', op: 'not_empty' }), points: 10 }, { filter: s({ field: 'phone', op: 'not_empty' }), points: 5 }, { filter: s({ field: 'company', op: 'not_empty' }), points: 5 }, { filter: s({ field: 'rating', op: 'any', value: ['Hot'] }), points: 25 }, { filter: s({ field: 'rating', op: 'any', value: ['Warm'] }), points: 10 }, { filter: s({ field: 'source', op: 'any', value: ['Referral', 'Online booking'] }), points: 15 }]), signals: JSON.stringify({ email_opened: 2, email_clicked: 5, email_replied: 15, call_completed: 10, meeting_held: 20, form_submitted: 10 }) });
  db.insert('folders', { name: 'Shared files', shared: 1, created_at: at });
  return { adminProfile, topRole };
}

