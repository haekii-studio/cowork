/**
 * 비밀번호 생성 및 변경 보안 정책입니다.
 * 영문과 숫자를 모두 포함한 8자 이상이거나, 조합과 무관하게 12자 이상이면 허용합니다.
 */
export class PasswordPolicy {
  static readonly MIN_LENGTH = 8;
  static readonly PASSPHRASE_LENGTH = 12;
  static readonly MAX_LENGTH = 128;
  static readonly POLICY_ERROR_MESSAGE =
    "비밀번호는 영문과 숫자를 포함한 8자 이상이거나 12자 이상이어야 해요.";
  static readonly MAX_LENGTH_ERROR_MESSAGE = "비밀번호는 128자 이하로 입력해 주세요.";

  private static readonly HAS_LETTER = /[A-Za-z]/;
  private static readonly HAS_DIGIT = /[0-9]/;

  static isValid(password: string): boolean {
    return this.validate(password).valid;
  }

  static validate(password: string): { valid: true } | { valid: false; message: string } {
    if (password.length > this.MAX_LENGTH) {
      return { valid: false, message: this.MAX_LENGTH_ERROR_MESSAGE };
    }
    if (password.length < this.MIN_LENGTH) {
      return { valid: false, message: this.POLICY_ERROR_MESSAGE };
    }
    if (password.length >= this.PASSPHRASE_LENGTH) {
      return { valid: true };
    }
    if (this.HAS_LETTER.test(password) && this.HAS_DIGIT.test(password)) {
      return { valid: true };
    }
    return { valid: false, message: this.POLICY_ERROR_MESSAGE };
  }
}
