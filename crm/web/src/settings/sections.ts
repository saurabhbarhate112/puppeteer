import type { AdminPerms } from '../../../shared/types.ts';
/** Every settings page: used by the menu, the search box and the help page. */
export interface Section { key: string; label: string; group: string; admin?: keyof AdminPerms; words?: string; help: string }
export const SECTIONS: Section[] = [
  { key: 'profile', label: 'Profile', group: 'You', words: 'name phone signature photo time zone away', help: 'Your name, signature and time zone.' },
  { key: 'security', label: 'Password and sign-in', group: 'You', words: 'password two-step 2fa sessions devices', help: 'Password, two-step sign-in and where you are signed in.' },
  { key: 'notifications', label: 'Notifications', group: 'You', words: 'alerts desktop email', help: 'Choose what you hear about, and how.' },
  { key: 'mailboxes', label: 'Email accounts', group: 'You', words: 'imap smtp gmail outlook inbox mailbox', help: 'Connect your mailbox to send and receive email here.' },
  { key: 'keys', label: 'Apps and calendar link', group: 'You', words: 'api keys token ical calendar subscribe', help: 'Keys for other programs, and a calendar link for your phone.' },

  { key: 'company', label: 'Company', group: 'Company', admin: 'setup', words: 'name logo language date currency financial year colour address', help: 'Name, logo, language, dates and business hours.' },
  { key: 'currencies', label: 'Currencies', group: 'Company', admin: 'setup', words: 'exchange rate money', help: 'Sell in more than one currency.' },
  { key: 'people', label: 'People', group: 'Company', admin: 'users', words: 'users team invite add colleague employee', help: 'Add colleagues and choose what they can do.' },
  { key: 'profiles', label: 'Permissions', group: 'Company', admin: 'security', words: 'profiles rights access fields hidden', help: 'What each kind of user may see and do.' },
  { key: 'roles', label: 'Roles and groups', group: 'Company', admin: 'security', words: 'hierarchy manager team group', help: 'Who reports to whom.' },
  { key: 'sharing', label: 'Record sharing', group: 'Company', admin: 'security', words: 'private public visibility rules', help: 'Who can see whose records.' },
  { key: 'territories', label: 'Territories', group: 'Company', admin: 'security', words: 'region area', help: 'Give regions or segments their own team.' },

  { key: 'modules', label: 'Modules and fields', group: 'Make it yours', admin: 'customize', words: 'custom fields layout form rename menu rules validation lock formula', help: 'Add fields, arrange forms, create your own modules.' },
  { key: 'pipelines', label: 'Sales pipelines', group: 'Make it yours', admin: 'customize', words: 'stages probability deals funnel', help: 'The stages your deals go through.' },
  { key: 'lists', label: 'Lists and tags', group: 'Make it yours', admin: 'customize', words: 'picklist dropdown options tags labels global set', help: 'Shared dropdown lists and tags.' },
  { key: 'tabs', label: 'Web tabs', group: 'Make it yours', admin: 'customize', words: 'website link menu', help: 'Show other web pages in the menu.' },
  { key: 'templates', label: 'Email templates', group: 'Make it yours', words: 'message snippet canned', help: 'Messages you send often.' },
  { key: 'documents', label: 'Quotes and invoices', group: 'Make it yours', admin: 'setup', words: 'pdf paper bank payment terms footer', help: 'How your PDF documents look and how you get paid.' },

  { key: 'workflows', label: 'Workflows', group: 'Automation', admin: 'automation', words: 'automatic rule trigger when webhook', help: 'When something happens, do something.' },
  { key: 'cadences', label: 'Follow-up sequences', group: 'Automation', admin: 'automation', words: 'cadence drip series', help: 'A series of emails and tasks that stops when someone replies.' },
  { key: 'assignment', label: 'Assignment rules', group: 'Automation', admin: 'automation', words: 'round robin distribute owner', help: 'Hand out new records fairly.' },
  { key: 'scoring', label: 'Scoring', group: 'Automation', admin: 'automation', words: 'lead score points hot', help: 'Points that show who is most interested.' },
  { key: 'blueprints', label: 'Guided processes', group: 'Automation', admin: 'automation', words: 'blueprint process steps transition', help: 'Make sure every step is followed.' },
  { key: 'approvals', label: 'Approval rules', group: 'Automation', admin: 'automation', words: 'approve discount manager', help: 'Ask a manager before something goes ahead.' },
  { key: 'buttons', label: 'Buttons and macros', group: 'Automation', admin: 'automation', words: 'one click macro link custom', help: 'Several steps in one click.' },
  { key: 'activity', label: 'Automation activity', group: 'Automation', admin: 'automation', words: 'errors failed queue log', help: 'What ran, what is waiting, what went wrong.' },

  { key: 'webforms', label: 'Web forms', group: 'Customers', admin: 'automation', words: 'website lead capture form embed case', help: 'Turn website visitors into leads.' },
  { key: 'booking', label: 'Booking pages', group: 'Customers', words: 'calendar appointment schedule meeting link', help: 'Let customers pick a time with you.' },
  { key: 'portal', label: 'Customer portal', group: 'Customers', admin: 'setup', words: 'login customers self service', help: 'Customers see their quotes, invoices and cases.' },
  { key: 'unsubscribes', label: 'Unsubscribed addresses', group: 'Customers', admin: 'massEmail', words: 'opt out', help: 'People who do not want mass email.' },

  { key: 'integrations', label: 'Connections', group: 'Data and system', admin: 'setup', words: 'smtp slack teams twilio whatsapp sms claude ai api webhook integration', help: 'Email, text messages, chat and the AI assistant.' },
  { key: 'imports', label: 'Import history', group: 'Data and system', words: 'csv excel upload undo', help: 'What was imported, and undo.' },
  { key: 'bin', label: 'Recycle bin', group: 'Data and system', words: 'deleted restore trash', help: 'Get deleted records back.' },
  { key: 'backups', label: 'Backups', group: 'Data and system', admin: 'data', words: 'restore download save copy', help: 'Automatic copies of everything, and restore.' },
  { key: 'policy', label: 'Security rules', group: 'Data and system', admin: 'security', words: 'password two-step ip allowed session timeout', help: 'Sign-in rules for everyone.' },
  { key: 'audit', label: 'Audit log', group: 'Data and system', admin: 'security', words: 'history who changed log', help: 'Who did what, and when.' },
  { key: 'system', label: 'System', group: 'Data and system', admin: 'setup', words: 'storage version sample data size health', help: 'Storage, version and sample data.' },
];
