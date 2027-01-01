export interface OwnerUser {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
}

export interface OwnerSession {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
  kind: "owner_session";
  iat?: number;
  exp?: number;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

export interface TokenVerifier {
  verifyIdToken(idToken: string): Promise<VerifiedFirebaseToken>;
}

export type AuthErrorCode =
  | "UNAUTHENTICATED"
  | "INVALID_TOKEN"
  | "FORBIDDEN_EMAIL"
  | "CSRF_ORIGIN_MISMATCH"
  | "AUTH_CONFIG_ERROR"
  | "INVALID_CREDENTIALS"
  | "INVALID_EMAIL"
  | "INVALID_PASSWORD"
  | "USER_DISABLED";

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly status: 400 | 401 | 403 | 500;

  constructor(
    code: AuthErrorCode,
    status: 400 | 401 | 403 | 500,
    message: string
  ) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}
