export interface FormattedResponse<T> {
  success: boolean;
  data: T | null;
  error: { statusCode: number; message: string } | null;
}
