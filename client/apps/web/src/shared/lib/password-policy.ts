export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_PASSPHRASE_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_PLACEHOLDER = "영문·숫자 포함 8자 이상 (또는 12자 이상)";
export const PASSWORD_HINT = "영문·숫자 포함 8자 이상 또는 조합 무관 12자 이상";
export const PASSWORD_POLICY_ERROR =
  "비밀번호는 영문과 숫자를 포함한 8자 이상이거나 12자 이상이어야 해요.";
export const PASSWORD_MAX_LENGTH_ERROR = "비밀번호는 128자 이하로 입력해 주세요.";

const HAS_LETTER = /[A-Za-z]/;
const HAS_DIGIT = /[0-9]/;

export function validateNewPassword(password: string): string | null {
  if (password.length > PASSWORD_MAX_LENGTH) {
    return PASSWORD_MAX_LENGTH_ERROR;
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return PASSWORD_POLICY_ERROR;
  }
  if (password.length >= PASSWORD_PASSPHRASE_LENGTH) {
    return null;
  }
  if (HAS_LETTER.test(password) && HAS_DIGIT.test(password)) {
    return null;
  }
  return PASSWORD_POLICY_ERROR;
}
