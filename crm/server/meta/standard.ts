/** The modules, fields and starting layouts that ship with Hearth. Everything here can be customised afterwards. */
import type { FieldOptions, FieldType, ModuleFeatures, PickOption, Stage } from '../../shared/types.ts';

export interface StdField { key: string; label: string; type: FieldType; required?: boolean; readonly?: boolean; unique?: boolean; def?: any; help?: string; personal?: boolean; hiddenInLayout?: boolean; options?: FieldOptions }
export interface StdModule {
  key: string; label: string; plural: string; icon: string; group: string; features: ModuleFeatures; sharing?: 'read' | 'edit';
  sections: [string, StdField[], number?][];
  columns: string[];
  views?: { name: string; filter?: any; sort?: any; kind?: string; group?: string }[];
}

const f = (key: string, label: string, type: FieldType, x: Partial<StdField> = {}): StdField => ({ key, label, type, ...x });
const pick = (key: string, label: string, opts: string, x: Partial<StdField> = {}): StdField => ({
  key, label, type: 'picklist', ...x,
  options: { options: opts.split('|').map((o): PickOption => { const [value, color] = o.split(':'); return color ? { value, color } : { value }; }), ...(opts.includes(':') ? { colored: true } : {}), ...x.options },
});
const look = (key: string, label: string, module: string, x: Partial<StdField> = {}): StdField => ({ key, label, type: 'lookup', ...x, options: { module } });
const auto = (label: string, prefix: string): StdField => f('number', label, 'autonumber', { readonly: true, options: { prefix, digits: 5, next: 1 } });

const SOURCES = 'Website|Referral|Advertisement|Cold call|Email campaign|Social media|Trade show|Partner|Web form|Online booking|Other';
const INDUSTRIES = 'Agriculture|Automotive|Construction|Consulting|Education|Energy|Finance|Food & beverage|Government|Healthcare|Hospitality|Insurance|Legal|Manufacturing|Media|Non-profit|Real estate|Retail|Technology|Telecommunications|Transport & logistics|Other';
const PRIORITY = 'High:red|Normal:gray|Low:blue';
const address = (p: string, label: string): StdField[] => [
  f(`${p}street`, `${label}street`, 'text'), f(`${p}city`, `${label}city`, 'text'), f(`${p}state`, `${label}state`, 'text'), f(`${p}zip`, `${label}postcode`, 'text'), f(`${p}country`, `${label}country`, 'text'),
].map((x) => ({ ...x, label: x.label[0].toUpperCase() + x.label.slice(1) }));
const billing = (): [string, StdField[], number?] => ['Addresses', [...address('billing_', 'billing '), ...address('shipping_', 'shipping ')]];
const moneyFields = (): [string, StdField[], number?] => ['Totals', [
  f('subtotal', 'Subtotal', 'currency', { readonly: true, hiddenInLayout: true }), f('discount', 'Order discount', 'decimal', { hiddenInLayout: true, def: 0 }),
  pick('discount_type', 'Discount type', 'percent|amount', { hiddenInLayout: true, def: 'percent' }), f('discount_total', 'Discount amount', 'currency', { readonly: true, hiddenInLayout: true }),
  f('tax_total', 'Tax', 'currency', { readonly: true, hiddenInLayout: true }), f('shipping', 'Shipping', 'currency', { hiddenInLayout: true, def: 0 }),
  f('adjustment', 'Adjustment', 'currency', { hiddenInLayout: true, def: 0 }), f('total', 'Total', 'currency', { readonly: true, hiddenInLayout: true }),
]];
const me = (field = 'owner_id') => ({ field, op: 'any', value: ['me'] });
const all = (...rules: any[]) => ({ logic: 'and', rules });

export const STANDARD: StdModule[] = [
  {
    key: 'leads', label: 'Lead', plural: 'Leads', icon: 'user-plus', group: 'Sales', features: { activities: true, emails: true, convert: true, person: true, address: true },
    sections: [
      ['Lead details', [
        f('first_name', 'First name', 'text'), f('last_name', 'Last name', 'text', { required: true }), f('company', 'Company', 'text'), f('title', 'Job title', 'text'),
        f('email', 'Email', 'email', { personal: true }), f('phone', 'Phone', 'phone', { personal: true }), f('mobile', 'Mobile', 'phone', { personal: true }), f('website', 'Website', 'url'),
        pick('status', 'Status', 'New:blue|Attempted contact:amber|Contacted:purple|Qualified:green|Nurturing:teal|Unqualified:gray', { def: 'New' }),
        pick('source', 'Source', SOURCES), pick('rating', 'Rating', 'Hot:red|Warm:amber|Cold:blue'), pick('industry', 'Industry', INDUSTRIES),
        f('annual_revenue', 'Annual revenue', 'currency'), f('employees', 'Employees', 'number'), f('email_opt_out', 'Email opt-out', 'boolean', { help: 'When on, this person never receives mass or automated email.' }),
        f('converted_at', 'Converted on', 'datetime', { readonly: true, hiddenInLayout: true }),
      ]],
      ['Address', address('', '')],
      ['About', [f('description', 'Description', 'textarea')], 1],
    ],
    columns: ['name', 'company', 'status', 'email', 'phone', 'source', 'score', 'owner_id', 'created_at'],
    views: [
      { name: 'New this week', filter: all({ field: 'created_at', op: 'relative', value: 'this_week' }) },
      { name: 'Hot leads', filter: all({ field: 'rating', op: 'any', value: ['Hot'] }), sort: [{ field: 'score', dir: 'desc' }] },
      { name: 'Converted leads', filter: all({ field: 'converted_at', op: 'not_empty' }), sort: [{ field: 'converted_at', dir: 'desc' }] },
      { name: 'Not contacted yet', filter: all({ field: 'status', op: 'any', value: ['New'] }, { field: 'last_activity_at', op: 'empty' }) },
    ],
  },
  {
    key: 'contacts', label: 'Contact', plural: 'Contacts', icon: 'user', group: 'Sales', features: { activities: true, emails: true, person: true, address: true },
    sections: [
      ['Contact details', [
        f('first_name', 'First name', 'text'), f('last_name', 'Last name', 'text', { required: true }), look('account_id', 'Company', 'accounts'), f('title', 'Job title', 'text'), f('department', 'Department', 'text'),
        f('email', 'Email', 'email', { personal: true }), f('secondary_email', 'Second email', 'email', { personal: true }), f('phone', 'Phone', 'phone', { personal: true }), f('mobile', 'Mobile', 'phone', { personal: true }),
        look('reports_to', 'Reports to', 'contacts'), pick('source', 'Source', SOURCES), f('birthday', 'Birthday', 'date', { personal: true }), f('linkedin', 'LinkedIn', 'url'),
        f('email_opt_out', 'Email opt-out', 'boolean', { help: 'When on, this person never receives mass or automated email.' }),
      ]],
      ['Address', address('', '')],
      ['About', [f('description', 'Description', 'textarea')], 1],
    ],
    columns: ['name', 'account_id', 'title', 'email', 'phone', 'owner_id', 'last_activity_at'],
    views: [{ name: 'No activity in 30 days', filter: { logic: 'or', rules: [{ field: 'last_activity_at', op: 'older_n', value: 30 }, { field: 'last_activity_at', op: 'empty' }] } }],
  },
  {
    key: 'accounts', label: 'Company', plural: 'Companies', icon: 'building', group: 'Sales', features: { activities: true, emails: true, address: true },
    sections: [
      ['Company details', [
        f('name', 'Company name', 'text', { required: true }), f('website', 'Website', 'url'), f('phone', 'Phone', 'phone'), f('email', 'Email', 'email'),
        pick('type', 'Type', 'Prospect:blue|Customer:green|Partner:purple|Supplier:teal|Competitor:red|Former customer:gray', { def: 'Prospect' }), pick('industry', 'Industry', INDUSTRIES),
        look('parent_id', 'Parent company', 'accounts'), f('annual_revenue', 'Annual revenue', 'currency'), f('employees', 'Employees', 'number'), f('tax_id', 'Tax / GST / VAT number', 'text'),
      ]],
      billing(), ['About', [f('description', 'Description', 'textarea')], 1],
    ],
    columns: ['name', 'type', 'industry', 'phone', 'website', 'owner_id', 'last_activity_at'],
    views: [{ name: 'Customers', filter: all({ field: 'type', op: 'any', value: ['Customer'] }) }],
  },
  {
    key: 'deals', label: 'Deal', plural: 'Deals', icon: 'handshake', group: 'Sales', features: { activities: true, emails: true, currency: true, pipeline: true },
    sections: [
      ['Deal details', [
        f('name', 'Deal name', 'text', { required: true }), f('amount', 'Amount', 'currency'), look('account_id', 'Company', 'accounts'), look('contact_id', 'Main contact', 'contacts'),
        f('close_date', 'Expected close', 'date', { required: true }), pick('pipeline', 'Pipeline', ''), pick('stage', 'Stage', '', { required: true, options: { colored: true } }),
        f('probability', 'Probability', 'percent', { options: { min: 0, max: 100 } }), f('expected_revenue', 'Expected revenue', 'formula', { readonly: true, options: { formula: '{amount} * {probability} / 100', result: 'currency' } }),
        pick('type', 'Type', 'New business|Existing business|Renewal'), pick('source', 'Source', SOURCES), look('campaign_id', 'Campaign', 'campaigns'),
        f('next_step', 'Next step', 'text'), pick('lost_reason', 'Lost reason', 'Price|Chose competitor|No budget|No decision|Missing feature|Bad timing|Other'), f('closed_at', 'Closed on', 'datetime', { readonly: true, hiddenInLayout: true }),
      ]],
      ['About', [f('description', 'Description', 'textarea')], 1],
    ],
    columns: ['name', 'amount', 'stage', 'account_id', 'close_date', 'probability', 'owner_id'],
    views: [
      { name: 'Pipeline board', kind: 'kanban', group: 'stage', filter: all(), sort: [{ field: 'close_date', dir: 'asc' }] },
      { name: 'Closing this month', filter: all({ field: 'close_date', op: 'relative', value: 'this_month' }, { field: 'closed_at', op: 'empty' }), sort: [{ field: 'close_date', dir: 'asc' }] },
      { name: 'Overdue deals', filter: all({ field: 'close_date', op: 'relative', value: 'overdue' }, { field: 'closed_at', op: 'empty' }) },
    ],
  },
  {
    key: 'tasks', label: 'Task', plural: 'Tasks', icon: 'check-circle', group: 'Activities', features: { calendar: true },
    sections: [['Task', [
      f('name', 'Task', 'text', { required: true }), f('due_date', 'Due date', 'date'), pick('priority', 'Priority', PRIORITY, { def: 'Normal' }),
      pick('status', 'Status', 'Not started:gray|In progress:blue|Waiting:amber|Deferred:purple|Completed:green', { def: 'Not started' }),
      f('related', 'Related to', 'related'), look('contact_id', 'Contact', 'contacts'), f('remind_at', 'Reminder', 'datetime'),
      pick('repeat', 'Repeat', 'Daily|Weekly|Every 2 weeks|Monthly|Quarterly|Yearly', { help: 'A new copy is created when you complete this one.' }), f('completed_at', 'Completed on', 'datetime', { readonly: true, hiddenInLayout: true }),
    ]], ['Details', [f('description', 'Description', 'textarea')], 1]],
    columns: ['name', 'due_date', 'priority', 'status', 'related', 'owner_id'],
    views: [
      { name: 'My open tasks', filter: all(me(), { field: 'status', op: 'none', value: ['Completed'] }), sort: [{ field: 'due_date', dir: 'asc' }] },
      { name: 'Overdue', filter: all({ field: 'due_date', op: 'relative', value: 'overdue' }, { field: 'status', op: 'none', value: ['Completed'] }), sort: [{ field: 'due_date', dir: 'asc' }] },
      { name: 'Due today', filter: all({ field: 'due_date', op: 'relative', value: 'today' }, { field: 'status', op: 'none', value: ['Completed'] }) },
    ],
  },
  {
    key: 'meetings', label: 'Meeting', plural: 'Meetings', icon: 'calendar', group: 'Activities', features: { calendar: true },
    sections: [['Meeting', [
      f('name', 'Title', 'text', { required: true }), f('start_at', 'Starts', 'datetime', { required: true }), f('end_at', 'Ends', 'datetime', { required: true }), f('all_day', 'All day', 'boolean'),
      f('location', 'Location', 'text'), f('meeting_url', 'Video link', 'url'), f('related', 'Related to', 'related'), look('contact_id', 'Contact', 'contacts'),
      f('attendees', 'Invite by email', 'text', { help: 'Comma-separated email addresses. They receive a calendar invitation when outgoing email is set up.' }),
      pick('status', 'Status', 'Scheduled:blue|Held:green|No show:amber|Cancelled:gray', { def: 'Scheduled' }), f('remind_at', 'Reminder', 'datetime'), pick('repeat', 'Repeat', 'Daily|Weekly|Every 2 weeks|Monthly|Quarterly|Yearly'),
    ]], ['Details', [f('description', 'Agenda and notes', 'textarea')], 1]],
    columns: ['name', 'start_at', 'end_at', 'status', 'related', 'location', 'owner_id'],
    views: [{ name: 'My upcoming meetings', filter: all(me(), { field: 'start_at', op: 'next_n', value: 30 }), sort: [{ field: 'start_at', dir: 'asc' }] }],
  },
  {
    key: 'calls', label: 'Call', plural: 'Calls', icon: 'phone', group: 'Activities', features: { calendar: true },
    sections: [['Call', [
      f('name', 'Subject', 'text', { required: true }), pick('direction', 'Direction', 'Outgoing:blue|Incoming:green|Missed:red', { def: 'Outgoing' }), f('start_at', 'When', 'datetime', { required: true }),
      f('duration', 'Minutes', 'number', { options: { min: 0 } }), pick('status', 'Status', 'Planned:blue|Completed:green|Cancelled:gray', { def: 'Planned' }),
      pick('outcome', 'Outcome', 'Interested:green|Call back:amber|Left voicemail:gray|No answer:gray|Busy:gray|Not interested:red|Wrong number:red'),
      f('phone_number', 'Phone number', 'phone'), f('related', 'Related to', 'related'), look('contact_id', 'Contact', 'contacts'), f('remind_at', 'Reminder', 'datetime'), f('recording_url', 'Recording link', 'url'),
    ]], ['Details', [f('description', 'Notes', 'textarea')], 1]],
    columns: ['name', 'direction', 'start_at', 'duration', 'status', 'outcome', 'related', 'owner_id'],
    views: [{ name: 'My planned calls', filter: all(me(), { field: 'status', op: 'any', value: ['Planned'] }), sort: [{ field: 'start_at', dir: 'asc' }] }],
  },
  {
    key: 'campaigns', label: 'Campaign', plural: 'Campaigns', icon: 'megaphone', group: 'Marketing', features: { activities: true },
    sections: [['Campaign details', [
      f('name', 'Campaign name', 'text', { required: true }), pick('type', 'Type', 'Email|Webinar|Trade show|Advertisement|Social media|Referral program|Direct mail|Other'),
      pick('status', 'Status', 'Planning:gray|Active:green|Paused:amber|Completed:blue|Cancelled:red', { def: 'Planning' }), f('start_date', 'Start date', 'date'), f('end_date', 'End date', 'date'),
      f('budget', 'Budget', 'currency'), f('actual_cost', 'Actual cost', 'currency'), f('expected_revenue', 'Expected revenue', 'currency'), f('expected_response', 'Expected response', 'percent'),
    ]], ['About', [f('description', 'Description', 'textarea')], 1]],
    columns: ['name', 'type', 'status', 'start_date', 'end_date', 'budget', 'owner_id'],
  },
  {
    key: 'products', label: 'Product', plural: 'Products', icon: 'package', group: 'Quotes & billing', features: {}, sharing: 'edit',
    sections: [['Product details', [
      f('name', 'Product name', 'text', { required: true }), f('code', 'Product code', 'text', { unique: true }), f('active', 'Available for sale', 'boolean', { def: true }), pick('category', 'Category', 'Hardware|Software|Service|Subscription|Accessory|Other'),
      f('unit_price', 'Unit price', 'currency'), f('cost_price', 'Cost price', 'currency'), f('tax_rate', 'Tax rate', 'percent', { def: 0 }), pick('unit', 'Unit', 'Each|Hour|Day|Month|Year|Kg|Metre|Box|Licence', { def: 'Each' }),
      look('vendor_id', 'Vendor', 'vendors'), f('track_stock', 'Track stock', 'boolean', { help: 'Stock goes down when an invoice is sent and up when a purchase order is received.' }), f('qty_in_stock', 'Quantity in stock', 'decimal', { def: 0 }), f('reorder_level', 'Reorder level', 'decimal'),
    ]], ['About', [f('description', 'Description', 'textarea')], 1]],
    columns: ['name', 'code', 'category', 'unit_price', 'tax_rate', 'qty_in_stock', 'active'],
    views: [{ name: 'Active products', filter: all({ field: 'active', op: 'true' }) }],
  },
  {
    key: 'price_books', label: 'Price book', plural: 'Price books', icon: 'book', group: 'Quotes & billing', features: {}, sharing: 'edit',
    sections: [['Price book', [f('name', 'Name', 'text', { required: true }), f('active', 'Active', 'boolean', { def: true }), f('description', 'Description', 'textarea')]]],
    columns: ['name', 'active', 'description', 'modified_at'],
  },
  {
    key: 'quotes', label: 'Quote', plural: 'Quotes', icon: 'file-text', group: 'Quotes & billing', features: { currency: true, lineItems: true, emails: true, activities: true },
    sections: [['Quote details', [
      f('name', 'Subject', 'text', { required: true }), auto('Quote number', 'QUO-'), pick('status', 'Status', 'Draft:gray|Sent:blue|Accepted:green|Declined:red|Expired:amber', { def: 'Draft' }),
      look('account_id', 'Company', 'accounts'), look('contact_id', 'Contact', 'contacts'), look('deal_id', 'Deal', 'deals'), f('valid_until', 'Valid until', 'date'), look('price_book_id', 'Price book', 'price_books'),
    ]], moneyFields(), billing(), ['Terms', [f('terms', 'Terms and conditions', 'textarea'), f('description', 'Note to customer', 'textarea')], 1]],
    columns: ['number', 'name', 'status', 'account_id', 'total', 'valid_until', 'owner_id'],
  },
  {
    key: 'sales_orders', label: 'Sales order', plural: 'Sales orders', icon: 'clipboard', group: 'Quotes & billing', features: { currency: true, lineItems: true, emails: true, activities: true },
    sections: [['Order details', [
      f('name', 'Subject', 'text', { required: true }), auto('Order number', 'SO-'), pick('status', 'Status', 'Created:gray|Approved:blue|Delivered:green|Cancelled:red', { def: 'Created' }),
      look('account_id', 'Company', 'accounts'), look('contact_id', 'Contact', 'contacts'), look('deal_id', 'Deal', 'deals'), look('quote_id', 'Quote', 'quotes'), f('due_date', 'Delivery due', 'date'), f('customer_po', 'Customer PO number', 'text'), look('price_book_id', 'Price book', 'price_books'),
    ]], moneyFields(), billing(), ['Terms', [f('terms', 'Terms and conditions', 'textarea'), f('description', 'Note to customer', 'textarea')], 1]],
    columns: ['number', 'name', 'status', 'account_id', 'total', 'due_date', 'owner_id'],
  },
  {
    key: 'invoices', label: 'Invoice', plural: 'Invoices', icon: 'receipt', group: 'Quotes & billing', features: { currency: true, lineItems: true, emails: true, activities: true, stock: 'out' },
    sections: [['Invoice details', [
      f('name', 'Subject', 'text', { required: true }), auto('Invoice number', 'INV-'), pick('status', 'Status', 'Draft:gray|Sent:blue|Part paid:purple|Paid:green|Overdue:red|Cancelled:gray', { def: 'Draft' }),
      look('account_id', 'Company', 'accounts'), look('contact_id', 'Contact', 'contacts'), look('deal_id', 'Deal', 'deals'), look('quote_id', 'Quote', 'quotes'), look('sales_order_id', 'Sales order', 'sales_orders'), f('invoice_date', 'Invoice date', 'date', { required: true }), f('due_date', 'Due date', 'date'),
      look('price_book_id', 'Price book', 'price_books'), f('amount_paid', 'Paid so far', 'currency', { readonly: true, def: 0 }), f('balance', 'Balance due', 'formula', { readonly: true, options: { formula: '{total} - {amount_paid}', result: 'currency' } }),
    ]], moneyFields(), billing(), ['Terms', [f('terms', 'Terms and conditions', 'textarea'), f('description', 'Note to customer', 'textarea')], 1]],
    columns: ['number', 'name', 'status', 'account_id', 'total', 'balance', 'due_date', 'owner_id'],
    views: [{ name: 'Unpaid', filter: all({ field: 'status', op: 'any', value: ['Sent', 'Part paid', 'Overdue'] }), sort: [{ field: 'due_date', dir: 'asc' }] }],
  },
  {
    key: 'vendors', label: 'Vendor', plural: 'Vendors', icon: 'truck', group: 'Quotes & billing', features: { activities: true, emails: true, address: true }, sharing: 'edit',
    sections: [['Vendor details', [f('name', 'Vendor name', 'text', { required: true }), f('email', 'Email', 'email'), f('phone', 'Phone', 'phone'), f('website', 'Website', 'url'), pick('category', 'Category', 'Supplies|Services|Manufacturing|Logistics|Other'), f('tax_id', 'Tax / GST / VAT number', 'text')]], ['Address', address('', '')], ['About', [f('description', 'Description', 'textarea')], 1]],
    columns: ['name', 'category', 'email', 'phone', 'website', 'owner_id'],
  },
  {
    key: 'purchase_orders', label: 'Purchase order', plural: 'Purchase orders', icon: 'cart', group: 'Quotes & billing', features: { currency: true, lineItems: true, emails: true, activities: true, stock: 'in' },
    sections: [['Order details', [
      f('name', 'Subject', 'text', { required: true }), auto('PO number', 'PO-'), pick('status', 'Status', 'Created:gray|Approved:blue|Received:green|Cancelled:red', { def: 'Created' }),
      look('vendor_id', 'Vendor', 'vendors', { required: true }), f('order_date', 'Order date', 'date'), f('due_date', 'Expected on', 'date'), f('tracking', 'Tracking number', 'text'),
    ]], moneyFields(), billing(), ['Terms', [f('terms', 'Terms and conditions', 'textarea'), f('description', 'Note to vendor', 'textarea')], 1]],
    columns: ['number', 'name', 'status', 'vendor_id', 'total', 'due_date', 'owner_id'],
  },
  {
    key: 'cases', label: 'Case', plural: 'Cases', icon: 'life-buoy', group: 'Support', features: { activities: true, emails: true },
    sections: [['Case details', [
      f('name', 'Subject', 'text', { required: true }), auto('Case number', 'CASE-'), pick('status', 'Status', 'New:blue|In progress:amber|Waiting on customer:purple|Escalated:red|Closed:green', { def: 'New' }), pick('priority', 'Priority', PRIORITY, { def: 'Normal' }),
      pick('type', 'Type', 'Question|Problem|Feature request|Complaint|Other'), pick('origin', 'Origin', 'Email|Phone|Web form|Portal|Chat|Other'), look('contact_id', 'Contact', 'contacts'), look('account_id', 'Company', 'accounts'), look('product_id', 'Product', 'products'),
      look('deal_id', 'Deal', 'deals'), f('email', 'Reported by (email)', 'email'), look('solution_id', 'Solution used', 'solutions'), f('closed_at', 'Closed on', 'datetime', { readonly: true, hiddenInLayout: true }),
    ]], ['Description', [f('description', 'What happened', 'textarea'), f('resolution', 'Resolution', 'textarea')], 1]],
    columns: ['number', 'name', 'status', 'priority', 'contact_id', 'account_id', 'owner_id', 'created_at'],
    views: [{ name: 'Open cases', filter: all({ field: 'status', op: 'none', value: ['Closed'] }), sort: [{ field: 'created_at', dir: 'asc' }] }],
  },
  {
    key: 'solutions', label: 'Solution', plural: 'Solutions', icon: 'lightbulb', group: 'Support', features: {}, sharing: 'edit',
    sections: [['Solution', [
      f('name', 'Question', 'text', { required: true }), auto('Solution number', 'SOL-'), pick('status', 'Status', 'Draft:gray|In review:amber|Published:green', { def: 'Draft', help: 'Published solutions appear in the customer portal.' }), pick('category', 'Category', 'Getting started|Billing|How-to|Troubleshooting|Policy|Other'), look('product_id', 'Product', 'products'),
    ]], ['Answer', [f('answer', 'Answer', 'textarea')], 1]],
    columns: ['number', 'name', 'status', 'category', 'product_id', 'modified_at'],
  },
];

export const DEFAULT_STAGES: Stage[] = [
  { name: 'Qualification', probability: 10, kind: 'open', forecast: 'pipeline', color: 'blue' },
  { name: 'Needs analysis', probability: 25, kind: 'open', forecast: 'pipeline', color: 'teal' },
  { name: 'Proposal sent', probability: 50, kind: 'open', forecast: 'best', color: 'purple' },
  { name: 'Negotiation', probability: 75, kind: 'open', forecast: 'commit', color: 'amber' },
  { name: 'Won', probability: 100, kind: 'won', forecast: 'closed', color: 'green' },
  { name: 'Lost', probability: 0, kind: 'lost', forecast: 'omitted', color: 'red' },
];

export const CURRENCIES: [string, string, string][] = [
  ['USD', 'US dollar', '$'], ['EUR', 'Euro', '€'], ['GBP', 'British pound', '£'], ['INR', 'Indian rupee', '₹'], ['AUD', 'Australian dollar', 'A$'], ['CAD', 'Canadian dollar', 'C$'], ['SGD', 'Singapore dollar', 'S$'], ['AED', 'UAE dirham', 'AED'],
  ['JPY', 'Japanese yen', '¥'], ['CNY', 'Chinese yuan', 'CN¥'], ['CHF', 'Swiss franc', 'CHF'], ['SEK', 'Swedish krona', 'SEK'], ['NOK', 'Norwegian krone', 'NOK'], ['DKK', 'Danish krone', 'DKK'], ['NZD', 'New Zealand dollar', 'NZ$'], ['ZAR', 'South African rand', 'R'],
  ['BRL', 'Brazilian real', 'R$'], ['MXN', 'Mexican peso', 'MX$'], ['PLN', 'Polish złoty', 'zł'], ['SAR', 'Saudi riyal', 'SAR'], ['HKD', 'Hong Kong dollar', 'HK$'], ['MYR', 'Malaysian ringgit', 'RM'], ['PHP', 'Philippine peso', '₱'], ['IDR', 'Indonesian rupiah', 'Rp'], ['THB', 'Thai baht', '฿'], ['KES', 'Kenyan shilling', 'KSh'], ['NGN', 'Nigerian naira', '₦'], ['TRY', 'Turkish lira', '₺'],
];
