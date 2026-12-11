export interface CredixAuthorizationResult {
  type: 'success' | 'error' | 'review' | 'unknown';
  authorizationNumber?: string;
  responseCode?: string;
  message?: string;
}
