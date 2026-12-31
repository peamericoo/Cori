// Discovery and user verification happen entirely inside the authenticator.
// Support the native JSON helpers and browsers with the original binary API.
export function supportsPasskeys(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext === true &&
    typeof PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials?.create === "function" &&
    typeof navigator.credentials?.get === "function"
  );
}

function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

function encode(value: ArrayBuffer) {
  let text = "";
  for (const byte of new Uint8Array(value)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function descriptor(value: PublicKeyCredentialDescriptorJSON): PublicKeyCredentialDescriptor {
  return { id: decode(value.id), type: "public-key" };
}

function serialize(result: Credential | null) {
  if (!(result instanceof PublicKeyCredential)) throw new Error("Chave indisponível.");
  if (typeof result.toJSON === "function") return result.toJSON();
  const response = result.response;
  const clientDataJSON = encode(response.clientDataJSON);
  return {
    type: result.type,
    id: result.id,
    rawId: encode(result.rawId),
    clientExtensionResults: result.getClientExtensionResults(),
    response:
      response instanceof AuthenticatorAttestationResponse
        ? {
            clientDataJSON,
            attestationObject: encode(response.attestationObject),
            transports: response.getTransports?.(),
          }
        : serializeAssertion(response as AuthenticatorAssertionResponse, clientDataJSON),
  };
}

function serializeAssertion(response: AuthenticatorAssertionResponse, clientDataJSON: string) {
  return {
    clientDataJSON,
    authenticatorData: encode(response.authenticatorData),
    signature: encode(response.signature),
    userHandle: response.userHandle ? encode(response.userHandle) : null,
  };
}

export async function registerCredential(
  options: PublicKeyCredentialCreationOptionsJSON,
  signal?: AbortSignal,
) {
  const publicKey: PublicKeyCredentialCreationOptions =
    PublicKeyCredential.parseCreationOptionsFromJSON?.(options) ?? {
      rp: options.rp,
      user: { ...options.user, id: decode(options.user.id) },
      challenge: decode(options.challenge),
      pubKeyCredParams: options.pubKeyCredParams,
      timeout: options.timeout,
      excludeCredentials: options.excludeCredentials?.map(descriptor),
      authenticatorSelection: options.authenticatorSelection,
      attestation: "none",
    };
  publicKey.authenticatorSelection = {
    ...publicKey.authenticatorSelection,
    residentKey: "required",
    requireResidentKey: true,
    userVerification: "required",
  };
  return serialize(await navigator.credentials.create({ publicKey, signal }));
}

export async function requestCredential(
  options: PublicKeyCredentialRequestOptionsJSON,
  signal?: AbortSignal,
) {
  const publicKey: PublicKeyCredentialRequestOptions =
    PublicKeyCredential.parseRequestOptionsFromJSON?.(options) ?? {
      rpId: options.rpId,
      challenge: decode(options.challenge),
      timeout: options.timeout,
      allowCredentials: options.allowCredentials?.map(descriptor),
    };
  publicKey.userVerification = "required";
  return serialize(await navigator.credentials.get({ publicKey, signal }));
}

export function passkeyMessage(error: unknown): string {
  const name = (error as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "AbortError")
    return "A confirmação foi cancelada ou expirou. Tente de novo.";
  if (name === "InvalidStateError") return "Uma chave já está cadastrada neste aparelho.";
  if (name === "SecurityError" || name === "NotSupportedError")
    return "A chave de acesso não está disponível neste navegador.";
  switch ((error as { statusCode?: number })?.statusCode) {
    case 403:
      return "Para criar uma chave, saia e entre novamente com a senha.";
    case 429:
      return "Aguarde um pouco antes de tentar de novo.";
    default:
      return "Não foi possível usar a chave de acesso. Tente de novo ou use sua senha.";
  }
}
