export type WriteErrorCode = "invalid" | "stale" | "conflict" | "state" | "build";

export class WriteError extends Error {
  readonly code: WriteErrorCode;

  constructor(code: WriteErrorCode, message: string) {
    super(message);
    this.name = "WriteError";
    this.code = code;
  }
}
