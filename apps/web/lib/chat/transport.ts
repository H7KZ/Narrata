/**
 * How the live source talks to a session: the API over HTTP + SSE (tests inject a fake).
 * Paths are API paths ("/sessions/<id>/…").
 */
import { apiUrl } from "../api";
import { downloadFile } from "../download";
import { llmHeaders } from "../llmSettings";

export interface TransportResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export interface Transport {
  getJson<T>(path: string): Promise<T>;
  /** Commands (POST) and artifact edits (PUT). Rejects only when the server cannot be reached. */
  send(method: "POST" | "PUT", path: string, body: unknown): Promise<TransportResponse>;
  /** Server-sent events: `onMessage` gets each event's JSON text. Returns a function that closes it. */
  events(path: string, onMessage: (data: string) => void, onError: () => void): () => void;
  /** Downloads a file (dataset export) without leaving the page; rejects with the server's message. */
  download(path: string): Promise<unknown>;
  /** Where the transport connects, for error messages ("http://localhost:4000"). */
  readonly where: string;
}

export const httpTransport: Transport = {
  async getJson<T>(path: string): Promise<T> {
    const res = await fetch(`${apiUrl()}${path}`);
    if (!res.ok) throw new Error(`GET ${path}: HTTP ${String(res.status)}`);
    return (await res.json()) as T;
  },
  send: (method, path, body) =>
    fetch(`${apiUrl()}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...llmHeaders() },
      body: JSON.stringify(body),
    }),
  events(path, onMessage, onError) {
    const source = new EventSource(`${apiUrl()}${path}`);
    source.onmessage = (m: MessageEvent<string>) => {
      onMessage(m.data);
    };
    source.onerror = onError;
    return () => {
      source.close();
    };
  },
  download: (path) => downloadFile(`${apiUrl()}${path}`),
  get where() {
    return apiUrl();
  },
};
