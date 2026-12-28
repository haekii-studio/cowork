import { z } from "zod";
import { PasswordPolicy } from "../domain/user/password.policy";

/**
 * 계정 생성, 초대 수락, 비밀번호 변경 API에서 공통으로 사용하는 비밀번호 검증 스키마입니다.
 * OpenAPI 문서에는 minLength(8)와 maxLength(128)가 그대로 노출되도록 유지합니다.
 */
export const newPasswordSchema = z
  .string()
  .min(PasswordPolicy.MIN_LENGTH, PasswordPolicy.POLICY_ERROR_MESSAGE)
  .max(PasswordPolicy.MAX_LENGTH, PasswordPolicy.MAX_LENGTH_ERROR_MESSAGE)
  .refine((value) => PasswordPolicy.isValid(value), {
    message: PasswordPolicy.POLICY_ERROR_MESSAGE,
  });
