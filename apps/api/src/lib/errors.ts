export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(options: {
    message: string;
    statusCode: number;
    code: string;
    details?: unknown;
    isOperational?: boolean;
  }) {
    super(options.message);
    this.name = "AppError";
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
  }
}

export const notFound = (message = "Resource not found") =>
  new AppError({ message, statusCode: 404, code: "NOT_FOUND" });

export const badRequest = (message = "Invalid request", details?: unknown) =>
  new AppError({ message, statusCode: 400, code: "VALIDATION_ERROR", details });
