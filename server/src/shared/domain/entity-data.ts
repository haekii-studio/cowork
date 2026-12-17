/**
 * 도메인 클래스에서 메서드를 제외한 데이터 프로퍼티만 추출하는 유틸리티 타입입니다.
 * 필드를 클래스 본문에 1회만 선언하고 생성자·복원·내부 변경의 타입 안전성을 유지합니다.
 */
export type EntityData<T> = {
  -readonly [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K];
};
