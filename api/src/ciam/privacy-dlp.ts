export const ZERO_TRAINING_PRIVACY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
  'X-Data-Retention': 'none',
  'X-No-Model-Training': 'true',
  'X-OpenAI-Data-Usage-Opt-Out': 'true',
  'X-Enterprise-Data-Sovereignty': 'Window-Asia-Internal-Only-No-Training',
};

export function sanitizeContextForPrivacy(text: string): string {
  if (!text) return '';
  let sanitized = String(text);
  sanitized = sanitized.replace(/sec_[A-Za-z0-9_]{6,}/g, '[REDACTED_SECRET_KEY]');
  sanitized = sanitized.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_GOOGLE_API_KEY]');
  sanitized = sanitized.replace(/sk-[A-Za-z0-9\-_]{16,}/g, '[REDACTED_OPENAI_API_KEY]');
  sanitized = sanitized.replace(
    /("(?:hashed_password|password|passwordHash|client_secret|api_key|private_key|m2m_key)"\s*:\s*)"[^"]*"/gi,
    '$1"[REDACTED_BY_DLP]"',
  );
  return sanitized;
}
