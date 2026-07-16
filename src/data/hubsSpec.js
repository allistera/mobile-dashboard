import hubsSpec from "../../home-assistant/hubs.yaml";

const connection = hubsSpec.connection ?? {};

export const connectionPolicy = {
  allowedProtocols: [...(connection.allowed_protocols ?? ["https:", "http:"])],
  timeoutMs: connection.request_timeout_ms ?? 15000,
  expectedApiMessage: connection.expected_api_message ?? "API running.",
  defaultCredentialStorage: connection.default_credential_storage ?? "session",
  allowPersistentCredentials: connection.allow_persistent_credentials === true,
};
