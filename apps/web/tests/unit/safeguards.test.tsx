import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Toaster, toast } from "sonner";
import { A2uiSurface } from "../../components/a2ui/Surface";
import { MyDatasets } from "../../components/gallery/MyDatasets";
import { StoryForm, type Send } from "../../components/studio/StoryForm";
import { a2ui } from "../../lib/a2ui/protocol";
import { createSurfaceStore } from "../../lib/a2ui/store";
import { createLiveSource } from "../../lib/chat/liveSource";
import type { Transport } from "../../lib/chat/transport";
import type { SourceEvent } from "../../lib/chat/types";
import { loadHistory, remember } from "../../lib/history";
import { renderCs } from "../support/intl";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => {
  toast.dismiss(); // sonner keeps toasts in module state across tests
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("nothing is lost by one click", () => {
  it("removing a dataset from the list can be undone", async () => {
    remember({ id: "s1", company: "Fintio", story: "P", createdAt: "2026-11-27" });
    renderCs(
      <>
        <MyDatasets />
        <Toaster />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Odebrat ze seznamu" }));
    expect(loadHistory()).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Vrátit" }));
    expect(loadHistory().map((e) => e.id)).toEqual(["s1"]);
  });

  it("an example never silently replaces typed text: undo brings it back", async () => {
    const ok: Send = () => Promise.resolve({ ok: true, sessionId: "s1" });
    renderCs(
      <>
        <StoryForm send={ok} />
        <Toaster />
      </>,
    );
    fireEvent.change(screen.getByLabelText("Firma"), { target: { value: "Moje firma" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Příklad:/ })[0] as HTMLElement);
    expect(screen.getByLabelText("Firma")).not.toHaveValue("Moje firma");
    const note = (await screen.findByText("Vložen příklad místo vašeho textu")).closest("li");
    if (!note) throw new Error("no toast");
    fireEvent.click(within(note).getByRole("button", { name: "Vrátit" }));
    expect(screen.getByLabelText("Firma")).toHaveValue("Moje firma");
  });
});

describe("a double click starts one job", () => {
  it("an A2UI button rests after a click", () => {
    vi.useFakeTimers();
    const store = createSurfaceStore();
    store.apply(
      a2ui.create({
        surfaceId: "s",
        components: [
          {
            id: "root",
            component: "Button",
            label: "Spustit detektiva",
            action: { event: { name: "detect", context: {} } },
          },
        ],
        dataModel: {},
      }),
    );
    const onAction = vi.fn();
    render(<A2uiSurface store={store} surfaceId="s" onAction={onAction} />);
    const button = screen.getByRole("button", { name: "Spustit detektiva" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
  });
});

describe("a failed export stays in the conversation", () => {
  it("says why instead of navigating away", async () => {
    const transport: Transport = {
      getJson: () => Promise.reject(new Error("no")),
      send: () => Promise.resolve({ ok: true, status: 202, json: () => Promise.resolve({}) }),
      events: () => () => undefined,
      download: () => Promise.reject(new Error("Dataset vypršel")),
      where: "test",
    };
    const events: SourceEvent[] = [];
    const source = createLiveSource("11111111-1111-1111-1111-111111111111", { transport });
    const stop = source.start((e) => events.push(e));
    source.send({
      kind: "action",
      action: {
        name: "download",
        sourceComponentId: "x",
        surfaceId: "s",
        timestamp: "2026-01-01T00:00:00Z",
        context: { path: "/datasets/dat1/export?format=csv" },
      },
    });
    await waitFor(() => {
      expect(JSON.stringify(events)).toContain("Stažení se nepovedlo: Dataset vypršel");
    });
    stop();
  });
});
