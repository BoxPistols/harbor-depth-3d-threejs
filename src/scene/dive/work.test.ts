import { describe, expect, it, vi } from "vitest";
import { runWorker, type WorkReply } from "./work";

const fake = () => ({ postMessage: vi.fn(), terminate: vi.fn(), onmessage: null as ((e: MessageEvent<WorkReply<string>>) => void) | null, onerror: null });
const run = (worker: ReturnType<typeof fake>, signal: AbortSignal) => runWorker<string, string>(worker as unknown as Worker, "問い", () => {}, signal);

describe("働き手に任せる計算", () => {
  it("答えが届いたら、働き手を終わらせる", async () => {
    const worker = fake(), answer = run(worker, new AbortController().signal);
    worker.onmessage!({ data: { done: "答え" } } as MessageEvent<WorkReply<string>>);
    await expect(answer).resolves.toBe("答え");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("途中でやめたら、働き手も止める", async () => {
    const worker = fake(), stop = new AbortController(), answer = run(worker, stop.signal);
    stop.abort();
    await expect(answer).rejects.toThrow();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("始める前にやめていたら、計算させずに止める。別の所を続けて選んだとき、前の海の計算が残らない", async () => {
    const worker = fake(), stop = new AbortController();
    stop.abort();
    await expect(run(worker, stop.signal)).rejects.toThrow();
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
