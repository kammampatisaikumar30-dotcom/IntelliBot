import { expect, test, vi, afterEach } from "vitest";
import { stream } from "./api";
afterEach(() => vi.unstubAllGlobals());
test("delivers ordered deltas", async () => {
  vi.stubGlobal(
    "fetch",
    async () => new Response('{"delta":"hi"}\n{"delta":"!"}\n{"done":true}\n'),
  );
  let text = "";
  await stream({}, new AbortController().signal, (s) => (text += s));
  expect(text).toBe("hi!");
});
test.each(['{"error":"offline"}\n', '{"delta":"partial"}\n'])(
  "rejects incomplete streams %s",
  async (raw) => {
    vi.stubGlobal("fetch", async () => new Response(raw));
    await expect(
      stream({}, new AbortController().signal, vi.fn()),
    ).rejects.toThrow();
  },
);
