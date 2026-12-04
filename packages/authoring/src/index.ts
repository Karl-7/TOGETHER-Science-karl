// @together/authoring: assisted experiment authoring (prompt, output schema, server handler, caps).
export { AUTHOR_SYSTEM_PROMPT, VETTED_OPERATORS, SCENE_TEMPLATE_IDS, REFERENCE_CHANNELS, buildUserMessage, buildRepairMessage } from './prompt';
export { MANIFEST_JSON_SCHEMA, AUTHOR_OUTPUT_SCHEMA, ENCODED_SECTIONS, buildAuthorOutputSchema, fromWire, toWireData, schemaComplexity, type JsonSchema } from './schema';
export { SpendTracker, RateLimiter, costUsd, worstCaseUsd, priceOf, type TokenUsage } from './limits';
export {
  authorRequestSchema,
  handleAuthor,
  authoringConfig,
  authoringStatus,
  createAuthorState,
  DEFAULT_MODEL,
  MAX_INTENT_CHARS,
  type AuthorRequest,
  type AuthorEnv,
  type AuthorContext,
  type AuthorClient,
  type AuthorState,
  type AuthorResult,
  type AuthorSuccess,
  type AuthorErrorBody,
  type AuthorErrorCode,
  type AuthorUsage,
  type AuthoringConfig,
  type ParseManifestFn,
} from './handler';

export { authorHttpHandler, healthHttpHandler, clientIp, originAllowed, allowedOrigins, type HttpRequest, type HttpResponse } from './http';
export { MODULE_REGISTRY } from './registry';
