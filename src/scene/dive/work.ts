// 海の形などの重い計算を、画面とは別の働き手（Web Worker）に任せる。計算の間も、画面は止まらない

/** 働き手から届く知らせ：途中なら進み具合（0〜1）、終わりなら結果 */
export type WorkReply<Out> = { progress: number } | { done: Out };

/** 1回だけ計算させて、働き手を終わらせる。signalで途中でもやめられる */
export function runWorker<Ask, Out>(worker: Worker, ask: Ask, onProgress: (v: number) => void, signal: AbortSignal): Promise<Out> {
  return new Promise((resolve, reject) => {
    const stop = (error: unknown) => { worker.terminate(); reject(error); };
    if (signal.aborted) { stop(signal.reason); return; } // やめたあとでは、abort の知らせはもう来ない
    signal.addEventListener("abort", () => stop(signal.reason), { once: true });
    worker.onerror = (e) => stop(new Error(e.message));
    worker.onmessage = ({ data }: MessageEvent<WorkReply<Out>>) => {
      if ("progress" in data) { onProgress(data.progress); return; }
      worker.terminate();
      resolve(data.done);
    };
    worker.postMessage(ask);
  });
}
