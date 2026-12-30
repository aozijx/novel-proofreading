export type EditErrorCode = "invalid" | "stale" | "conflict" | "state" | "build";

export class EditError extends Error {
  readonly code: EditErrorCode;

  constructor(code: EditErrorCode, message: string) {
    super(message);
    this.name = "EditError";
    this.code = code;
  }
}
