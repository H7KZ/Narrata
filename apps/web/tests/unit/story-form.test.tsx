import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { StoryForm, type Send } from "../../components/studio/StoryForm";
import { renderCs } from "../support/intl";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const ok: Send = () => Promise.resolve({ ok: true, sessionId: "s1" });
const company = () => screen.getByLabelText("Firma");
const story = () => screen.getByLabelText("Příběh");
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Spustit agenty" }));

describe("StoryForm", () => {
  it("asks for the company first, then the story, and sends nothing", () => {
    const spy = vi.fn(ok);
    renderCs(<StoryForm send={spy} />);
    submit();
    expect(company()).toHaveAttribute("aria-invalid", "true");
    expect(company()).toHaveAccessibleDescription("Doplňte, o jakou firmu jde.");
    type(company(), "Firma");
    submit();
    expect(story()).toHaveAttribute("aria-invalid", "true");
    expect(spy).not.toHaveBeenCalled();
  });

  it("sends the trimmed input, with text files appended, and hands the session over", async () => {
    const spy = vi.fn(ok);
    const onSent = vi.fn();
    renderCs(<StoryForm send={spy} onSent={onSent} />);
    type(company(), "  Firma ");
    type(story(), " Klesly tržby. ");
    const file = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!file) throw new Error("no file input");
    fireEvent.change(file, { target: { files: [new File(["a;b"], "data.csv")] } });
    submit();
    await waitFor(() => {
      expect(onSent).toHaveBeenCalledWith({
        sessionId: "s1",
        company: "Firma",
        story: "Klesly tržby.\n\n[data.csv]\na;b",
      });
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("rejects files the API cannot take as text", () => {
    renderCs(<StoryForm send={ok} />);
    const file = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!file) throw new Error("no file input");
    fireEvent.change(file, { target: { files: [new File(["x"], "obrazek.png")] } });
    expect(screen.getByText(/obrazek\.png/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Odebrat obrazek.png" })).not.toBeInTheDocument();
  });

  it("shows a server error on its field and keeps the input", async () => {
    renderCs(
      <StoryForm send={() => Promise.resolve({ ok: false, message: "Příliš krátké", field: "story" })} />,
    );
    type(company(), "Firma");
    type(story(), "x");
    submit();
    expect(await screen.findByText("Příliš krátké")).toBeInTheDocument();
    expect(story()).toHaveAttribute("aria-invalid", "true");
    expect(story()).toHaveValue("x");
  });

  it("does not send twice while a request is running", async () => {
    const spy = vi.fn<Send>(() => new Promise(() => undefined));
    renderCs(<StoryForm send={spy} />);
    type(company(), "Firma");
    type(story(), "Příběh");
    const button = screen.getByRole("button", { name: "Spustit agenty" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole("button", { name: "Spouštím…" })).toBeDisabled();
  });

  it("fills the fields from an example and says examples run without a key", () => {
    renderCs(<StoryForm send={ok} />);
    expect(screen.getByText("Bez klíče poběží jen tyto nahrané příklady.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Příklad: Dodavatel" }));
    expect(company()).not.toHaveValue("");
    expect(story()).not.toHaveValue("");
  });

  it("words a server that cannot be reached instead of showing a raw error", async () => {
    const down: Send = () => Promise.resolve({ ok: false, message: "", reason: "serverDown" });
    renderCs(<StoryForm send={down} />);
    type(company(), "Firma");
    type(story(), "Od března zpoždění.");
    submit();
    expect(await screen.findByText("Server teď neodpovídá. Zkuste to za chvíli.")).toBeInTheDocument();
  });
});
