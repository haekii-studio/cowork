import type { AuthOtp, AuthOtpPurpose } from "./auth-otp";

export interface AuthOtpRepository {
  findLatestActive(email: string, purpose: AuthOtpPurpose): Promise<AuthOtp | null>;
  save(otp: AuthOtp): Promise<void>;
}

export const AUTH_OTP_REPOSITORY_TOKEN = Symbol("AUTH_OTP_REPOSITORY");
