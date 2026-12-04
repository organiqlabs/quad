/** Local stub for the Gemini endpoint, recording request bodies and headers. */
export type Stub = {
  url: string;
  bodies: string[];
  keys: (string | null)[];
  stop: () => void;
};

export function stubApi(
  response: unknown = {
    candidates: [{ content: { parts: [{ text: "feat: add a thing\n\nA short body." }] } }],
  },
): Stub {
  const bodies: string[] = [];
  const keys: (string | null)[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      bodies.push(await req.text());
      keys.push(req.headers.get("x-goog-api-key"));
      return Response.json(response);
    },
  });
  return {
    url: `http://localhost:${server.port}/generateContent`,
    bodies,
    keys,
    stop: () => server.stop(),
  };
}
