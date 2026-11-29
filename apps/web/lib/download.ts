/**
 * Downloads a file without leaving the page: fetch → blob → a temporary <a download>. A failed export
 * throws with the server's message instead of navigating the tab to a raw error page.
 */
export async function downloadFile(url: string, init: RequestInit = {}): Promise<string> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `HTTP ${String(res.status)}`);
  }
  const filename = filenameOf(res.headers.get("content-disposition")) ?? url.split("/").pop() ?? "download";
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(href);
  }, 10_000);
  return filename;
}

export function filenameOf(disposition: string | null): string | null {
  if (!disposition) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (star) return decodeURIComponent(star);
  return /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? null;
}
