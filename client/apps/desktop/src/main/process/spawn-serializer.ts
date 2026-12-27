/**
 * Windows에서 병렬 `spawn` 호출 시 익명 파이프 핸들이 다른 자식 프로세스로 잘못 상속되어
 * EOF가 닫히지 않는 문제를 방지하기 위해 spawn 진입부를 직렬화합니다.
 */
let spawnChain: Promise<void> = Promise.resolve();

export function withSerializedSpawn<T>(
  fn: () => T | Promise<T>,
  platform: NodeJS.Platform = process.platform,
): Promise<T> {
  if (platform !== "win32") {
    return Promise.resolve().then(fn);
  }

  let release!: () => void;
  const previous = spawnChain;
  spawnChain = new Promise<void>((resolve) => {
    release = resolve;
  });

  return previous.then(async () => {
    try {
      return await fn();
    } finally {
      release();
    }
  });
}
