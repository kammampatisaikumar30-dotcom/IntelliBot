export type User = { name: string; email: string };
export type Chat = {
  id: number;
  title: string;
  pinned: boolean;
  archived: boolean;
  updated: string;
};
export type Msg = { role: string; content: string; id: number };
export type Doc = { id: number; name: string };
export async function api<T = unknown>(
  path: string,
  data?: unknown,
  method = data ? "POST" : "GET",
): Promise<T> {
  const form = data instanceof FormData;
  const res = await fetch("/api/" + path, {
    method,
    headers: {
      "X-IntelliBot": "1",
      ...(!form && { "Content-Type": "application/json" }),
    },
    body: form ? data : JSON.stringify(data),
  });
  if (res.status === 401 && path === "users/me" && method === "GET")
    return null as T;
  const json = await res.json().catch(() => {
    throw Error("Server unavailable");
  });
  if (!res.ok) throw Error(json.error || "Request failed");
  return json;
}
export async function stream(
  data: unknown,
  signal: AbortSignal,
  append: (s: string) => void,
) {
  const res = await fetch("/api/chat/stream", {
    method: "POST",
    headers: { "X-IntelliBot": "1", "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  if (!res.ok) throw Error((await res.json()).error);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) throw Error("Connection interrupted.");
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line);
      if (event.error) throw Error(event.error);
      if (event.done) return;
      append(event.delta);
    }
  }
}
