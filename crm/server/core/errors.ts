export class AppError extends Error {
  status: number;
  fields?: Record<string, string>;
  data?: any;
  constructor(status: number, message: string, fields?: Record<string, string>, data?: any) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.data = data;
  }
}
export const bad = (m: string, fields?: Record<string, string>, data?: any) => new AppError(400, m, fields, data);
export const notFound = (m = 'Not found') => new AppError(404, m);
export const forbidden = (m = 'You do not have permission to do that') => new AppError(403, m);
export const conflict = (m: string, data?: any) => new AppError(409, m, undefined, data);
