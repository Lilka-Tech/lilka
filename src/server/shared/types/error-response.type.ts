export interface ErrorResponseBody {
  statusCode: number;
  message: string;
  errorCode: string;
  issues?: unknown;
}
