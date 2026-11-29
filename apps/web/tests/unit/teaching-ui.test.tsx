import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { StudentAssignment } from "../../components/teaching/StudentAssignment";
import { ManageAssignment } from "../../components/teaching/ManageAssignment";
import { downloadFile, filenameOf } from "../../lib/download";
import { loadDraft, saveDraft, saveReceipt } from "../../lib/teaching";
import { renderCs } from "../support/intl";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const ID = "11111111-1111-4111-8111-111111111111";
const SID = "22222222-2222-4222-8222-222222222222";

const assignment = (over: Record<string, unknown> = {}) => ({
  id: ID,
  title: "Cvičení",
  brief: "Najděte změnu.",
  showScore: true,
  revealed: false,
  revealAt: null,
  story: null,
  createdAt: "2026-11-29T10:00:00Z",
  ...over,
});

type Route = (url: string, init?: RequestInit) => unknown;
function mockFetch(route: Route) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const body = route(url, init);
      if (body instanceof Response) return Promise.resolve(body);
      return Promise.resolve(
        new Response(JSON.stringify(body ?? {}), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  return calls;
}

function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderCs(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("student: work in progress", () => {
  it("autosaves the draft and restores it after a reload", async () => {
    mockFetch((url) => (url.includes("/tables") ? { tables: [] } : assignment()));
    const first = renderWithQuery(<StudentAssignment id={ID} />);
    fireEvent.change(await screen.findByLabelText("Jméno nebo přezdívka"), { target: { value: "Jana" } });
    fireEvent.change(screen.getByLabelText("Co se stalo"), { target: { value: "Dodavatel zpožďuje" } });
    await waitFor(() => {
      expect(loadDraft(ID)?.findings[0]?.claim).toBe("Dodavatel zpožďuje");
    });
    first.unmount();

    renderWithQuery(<StudentAssignment id={ID} />);
    expect(await screen.findByDisplayValue("Jana")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Dodavatel zpožďuje")).toBeInTheDocument();
    expect(screen.getByText(/Obnovili jsme rozpracované odevzdání/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Začít znovu" }));
    expect(loadDraft(ID)).toBeNull();
  });

  it("explains what is missing instead of a silently disabled button", async () => {
    mockFetch((url) => (url.includes("/tables") ? { tables: [] } : assignment()));
    renderWithQuery(<StudentAssignment id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Odevzdat" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Vyplňte jméno");
  });

  it("still works when storage is blocked", async () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    mockFetch((url) => (url.includes("/tables") ? { tables: [] } : assignment()));
    renderWithQuery(<StudentAssignment id={ID} />);
    expect(await screen.findByLabelText("Jméno nebo přezdívka")).toBeInTheDocument();
    spy.mockRestore();
  });

  it("a submission is kept as a receipt: after reload the student sees it, then the lecturer's review", async () => {
    saveDraft(ID, { name: "x", findings: [{ claim: "x", start: "", affected: "" }], savedAt: "2026-01-01" });
    const calls = mockFetch((url, init) => {
      if (url.includes("/tables")) return { tables: [] };
      if (url.endsWith("/submissions") && init?.method === "POST")
        return new Response(
          JSON.stringify({
            id: SID,
            score: { recall: 0.5, precision: 1, matched: [] },
            receiptToken: "rcpt",
          }),
          { status: 201 },
        );
      if (url.includes(`/submissions/${SID}`))
        return {
          id: SID,
          name: "Jana",
          createdAt: "2026-11-29T10:00:00Z",
          findings: [{ claim: "Dodavatel zpožďuje", entities: ["SUP-002"], start: "2025-03-01" }],
          score: { recall: 0.5, precision: 1, matched: [] },
          review: { points: 8, maxPoints: 10, verdicts: ["accepted"], comment: "Výborně" },
        };
      return assignment();
    });
    renderWithQuery(<StudentAssignment id={ID} />);
    fireEvent.change(await screen.findByLabelText("Jméno nebo přezdívka"), { target: { value: "Jana" } });
    fireEvent.change(screen.getByLabelText("Co se stalo"), { target: { value: "Dodavatel zpožďuje" } });
    fireEvent.change(screen.getByLabelText("Od kdy"), { target: { value: "2025-03-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Odevzdat" }));

    expect(await screen.findByText("8 / 10 bodů")).toBeInTheDocument();
    expect(screen.getByText("Výborně")).toBeInTheDocument();
    expect(screen.getByText("Uznáno")).toBeInTheDocument();
    expect(loadDraft(ID)).toBeNull(); // the draft is gone once accepted
    const own = calls.find((c) => c.url.includes(`/submissions/${SID}`));
    expect((own?.init?.headers as Record<string, string>)["x-receipt-token"]).toBe("rcpt");
    expect(own?.url).not.toContain("rcpt"); // the secret never goes in a URL
  });

  it("a receipt whose submission cannot be read says so", async () => {
    saveReceipt(ID, { id: SID, token: "bad", at: "2026-01-01" });
    mockFetch((url) => {
      if (url.includes("/tables")) return { tables: [] };
      if (url.includes(`/submissions/${SID}`))
        return new Response(JSON.stringify({ error: "Neplatné" }), { status: 403 });
      return assignment();
    });
    renderWithQuery(<StudentAssignment id={ID} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("nepodařilo načíst");
  });
});

describe("lecturer: manual review", () => {
  it("sends points, a verdict per finding and a comment with the manage token", async () => {
    window.location.hash = "#t=secret";
    const calls = mockFetch((url, init) => {
      if (url.endsWith("/review") && init?.method === "PUT")
        return JSON.parse(init.body as string) as unknown;
      return {
        assignment: assignment(),
        story: [
          {
            id: "sp1",
            title: "Zpoždění",
            description: "",
            start: "2025-03-01",
            entityIds: [],
            segmentValues: [],
          },
        ],
        submissions: [
          {
            id: SID,
            name: "Jana",
            createdAt: "2026-11-29T10:00:00Z",
            findings: [
              { claim: "A", entities: [], start: "2025-03-01" },
              { claim: "B", entities: [], start: "2025-04-01" },
            ],
            score: { recall: 1, precision: 0.5, matched: [{ storyPointId: "sp1", findingIndex: 0 }] },
            review: null,
            reviewedAt: null,
          },
        ],
      };
    });
    renderWithQuery(<ManageAssignment id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: /Jana/ }));
    // the automatic hit pre-fills "accepted" for finding 1; the lecturer rejects finding 2
    expect(screen.getByText(/Automaticky: trefa – Zpoždění/)).toBeInTheDocument();
    const second = screen.getByRole("radiogroup", { name: "Hodnocení zjištění 2" });
    fireEvent.click(second.querySelectorAll("button")[1] as HTMLButtonElement);
    fireEvent.change(screen.getByLabelText("Body"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Komentář pro studenta"), { target: { value: "Druhé neplatí" } });
    fireEvent.click(screen.getByRole("button", { name: "Uložit hodnocení" }));

    await waitFor(() => {
      expect(calls.some((c) => c.url.endsWith("/review"))).toBe(true);
    });
    const put = calls.find((c) => c.url.endsWith("/review"));
    expect((put?.init?.headers as Record<string, string>)["x-manage-token"]).toBe("secret");
    expect(JSON.parse(put?.init?.body as string)).toEqual({
      points: 6,
      maxPoints: 10,
      verdicts: ["accepted", "rejected"],
      comment: "Druhé neplatí",
    });
    window.location.hash = "";
  });
});

describe("downloads stay on the page", () => {
  it("saves the file under the server's name", async () => {
    const created = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    mockFetch(
      () =>
        new Response("a,b", {
          status: 200,
          headers: { "content-disposition": 'attachment; filename="vysledky.csv"' },
        }),
    );
    await expect(downloadFile("http://api/x.csv")).resolves.toBe("vysledky.csv");
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("a failed export throws the server's message and never navigates", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    mockFetch(() => new Response(JSON.stringify({ error: "Dataset vypršel" }), { status: 404 }));
    await expect(downloadFile("http://api/x")).rejects.toThrow("Dataset vypršel");
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it("reads plain and RFC 5987 filenames", () => {
    expect(filenameOf('attachment; filename="a.xlsx"')).toBe("a.xlsx");
    expect(filenameOf("attachment; filename*=UTF-8''v%C3%BDsledky.csv")).toBe("výsledky.csv");
    expect(filenameOf(null)).toBeNull();
  });
});
