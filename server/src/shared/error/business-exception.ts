import type { ErrorCode } from "./error-code";

export class BusinessException extends Error {
  readonly errorCode: ErrorCode;
  readonly fieldErrors?: ReadonlyArray<FieldError>;

  constructor(
    errorCode: ErrorCode,
    detail?: string,
    fieldErrors?: ReadonlyArray<FieldError>,
  ) {
    super(detail ?? errorCode.defaultMessage);
    this.name = "BusinessException";
    this.errorCode = errorCode;
    this.fieldErrors = fieldErrors;
  }
}

export interface FieldError {
  field: string;
  message: string;
}
