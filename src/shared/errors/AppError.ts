const DEBUG = false;

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(message: string, code = "INTERNAL_001", statusCode = 500, details?: unknown) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    if (DEBUG) {
      Error.captureStackTrace?.(this, this.constructor);
    }
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, code = "BAD_REQUEST_001", details?: unknown) {
    super(message, code, 400, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string, code = "AUTH_001", details?: unknown) {
    super(message, code, 401, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string, code = "AUTH_003", details?: unknown) {
    super(message, code, 403, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, code = "NOT_FOUND_001", details?: unknown) {
    super(message, code, 404, details);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = "CONFLICT_001", details?: unknown) {
    super(message, code, 409, details);
  }
}

export class InternalError extends AppError {
  constructor(message: string, code = "INTERNAL_001", details?: unknown) {
    super(message, code, 500, details);
  }
}
