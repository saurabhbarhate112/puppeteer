/** Types shared by the server and the browser app. */

export type FieldType =
  | 'text' | 'textarea' | 'richtext' | 'email' | 'phone' | 'url'
  | 'number' | 'decimal' | 'currency' | 'percent'
  | 'date' | 'datetime' | 'boolean'
  | 'picklist' | 'multipicklist'
  | 'lookup' | 'user' | 'related'
  | 'autonumber' | 'formula' | 'rollup' | 'subform' | 'file';

export interface PickOption { value: string; color?: string; inactive?: boolean }

export interface FieldOptions {
  options?: PickOption[];
  /** Global picklist set id: when set, options come from the shared list. */
  setId?: number;
  /** Lookup target module. */
  module?: string;
  /** Lookup filter – narrows which records can be picked. */
  lookupFilter?: Filter;
  /** Formula source and result type. */
  formula?: string;
  result?: 'number' | 'currency' | 'percent' | 'text' | 'date' | 'boolean';
  /** Roll-up summary. */
  rollup?: { module: string; lookup: string; fn: 'count' | 'sum' | 'avg' | 'min' | 'max'; field?: string; filter?: Filter };
  /** Auto number. */
  prefix?: string; digits?: number; next?: number;
  /** Dependent picklist: this field's allowed values per controlling value. */
  dependsOn?: string; dependency?: Record<string, string[]>;
  /** Subform columns. */
  columns?: { key: string; label: string; type: 'text' | 'number' | 'currency' | 'date' | 'picklist' | 'boolean'; options?: string[] }[];
  decimals?: number;
  min?: number; max?: number; maxLength?: number;
  colored?: boolean;
}

export interface FieldDef {
  id: number;
  module: string;
  key: string;
  label: string;
  type: FieldType;
  options: FieldOptions;
  required: boolean;
  unique: boolean;
  /** Shipped with the product: can be relabelled/hidden but not deleted. */
  system: boolean;
  /** Maintained by the server; never written by users. */
  readonly: boolean;
  encrypted: boolean;
  personal: boolean;
  help: string;
  defaultValue: any;
  position: number;
  /** Effective access for the current user (only sent to the browser). */
  access?: 'edit' | 'readonly';
}

export interface ModuleFeatures {
  currency?: boolean; lineItems?: boolean; activities?: boolean; emails?: boolean;
  convert?: boolean; pipeline?: boolean; stock?: 'in' | 'out'; address?: boolean; person?: boolean; calendar?: boolean;
}

export interface ModuleDef {
  key: string;
  label: string;
  plural: string;
  icon: string;
  group: string;
  position: number;
  hidden: boolean;
  custom: boolean;
  sharing: 'private' | 'read' | 'edit';
  features: ModuleFeatures;
  fields: FieldDef[];
  /** Effective permissions for the current user (only sent to the browser). */
  perms?: ModulePerms;
}

export interface ModulePerms { read: boolean; create: boolean; edit: boolean; delete: boolean; import: boolean; export: boolean }

export type FilterOp =
  | 'is' | 'is_not' | 'contains' | 'not_contains' | 'starts' | 'ends' | 'empty' | 'not_empty'
  | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'between'
  | 'on' | 'before' | 'after' | 'date_between' | 'relative' | 'last_n' | 'next_n' | 'older_n' | 'later_n'
  | 'true' | 'false' | 'any' | 'none';

export interface Rule { field: string; op: FilterOp; value?: any; value2?: any }
export interface Filter { logic: 'and' | 'or'; rules: (Rule | Filter)[] }
export const isGroup = (r: Rule | Filter): r is Filter => Array.isArray((r as Filter).rules);

export interface LayoutSection { id: string; title: string; columns: 1 | 2; fields: { key: string; required?: boolean; readonly?: boolean }[]; collapsed?: boolean }
export interface Layout { id: number; module: string; name: string; isDefault: boolean; sections: LayoutSection[]; profileIds: number[] }
export interface LayoutRule {
  id: number; module: string; name: string; active: boolean; when: Filter;
  then: { show?: string[]; hide?: string[]; require?: string[]; readonly?: string[] };
}

export interface Stage { name: string; probability: number; kind: 'open' | 'won' | 'lost'; forecast: 'pipeline' | 'best' | 'commit' | 'closed' | 'omitted'; color?: string }
export interface Pipeline { id: number; name: string; isDefault: boolean; stages: Stage[]; position: number }

export type Rec = Record<string, any> & { id: number };

/** One step an automation can perform. Used by workflows, blueprints, approvals, macros and cadences. */
export type Action =
  | { type: 'update_field'; field: string; value: any }
  | { type: 'create_task'; subject: string; dueInDays?: number; priority?: string; assignTo?: string; description?: string }
  | { type: 'create_meeting'; subject: string; inDays?: number; time?: string; durationMin?: number }
  | { type: 'create_call'; subject: string; inDays?: number; time?: string }
  | { type: 'create_record'; module: string; values: Record<string, any>; linkField?: string }
  | { type: 'send_email'; to: string[]; templateId?: number; subject?: string; body?: string }
  | { type: 'send_sms'; body: string; channel?: 'sms' | 'whatsapp' }
  | { type: 'notify'; to: string[]; message: string }
  | { type: 'post_chat'; message: string }
  | { type: 'assign'; to?: string; ruleId?: number }
  | { type: 'add_tags'; tags: string[] }
  | { type: 'remove_tags'; tags: string[] }
  | { type: 'webhook'; url: string; method?: 'POST' | 'PUT' | 'GET'; headers?: Record<string, string>; body?: string }
  | { type: 'convert_lead'; createDeal?: boolean }
  | { type: 'start_cadence'; cadenceId: number }
  | { type: 'add_note'; body: string };

export interface AdminPerms {
  /** Full setup access. */ setup?: boolean;
  users?: boolean; customize?: boolean; automation?: boolean; data?: boolean; security?: boolean;
  /** May mass-email, manage templates shared with everyone. */ massEmail?: boolean;
  reports?: boolean; viewAll?: boolean; editAll?: boolean; bulk?: boolean;
}
export interface ProfilePerms {
  modules: Record<string, Partial<ModulePerms>>;
  fields: Record<string, 'hidden' | 'readonly'>;
  admin: AdminPerms;
}
