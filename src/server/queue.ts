// 进程内写队列：同一进程内串行写盘，避免两个请求同时读改写同一批文件
const MAX_QUEUE_DEPTH = 8;

export class QueueFullError extends Error {}

let queue: Promise<unknown> = Promise.resolve();
let queueDepth = 0;

export function enqueue<T>(task: () => Promise<T>): Promise<T> {
  if (queueDepth >= MAX_QUEUE_DEPTH) return Promise.reject(new QueueFullError("服务繁忙，请稍后重试"));
  queueDepth += 1;
  const run = queue.then(task, task);
  queue = run.then(
    () => { queueDepth -= 1; },
    () => { queueDepth -= 1; },
  );
  return run;
}
