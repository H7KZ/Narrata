import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import {
  clearLlmSettings,
  llmHeaders,
  maskKey,
  readLlmSettings,
  saveLlmSettings,
} from "../../lib/llmSettings";
import { LlmSettingsForm } from "../../components/settings/LlmSettingsForm";
import { renderCs } from "../support/intl";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => {
  clearLlmSettings();
});

describe("llmSettings store", () => {
  it("keeps the key in sessionStorage unless the user asks to remember it", () => {
    saveLlmSettings({ provider: "openai", model: "gpt-5", apiKey: "sk-123456789", remember: false });
    expect(window.sessionStorage.getItem("narrata.llm")).toContain("sk-123456789");
    expect(window.localStorage.getItem("narrata.llm")).toBeNull();
    saveLlmSettings({ provider: "openai", model: "gpt-5", apiKey: "sk-123456789", remember: true });
    expect(window.sessionStorage.getItem("narrata.llm")).toBeNull();
    expect(window.localStorage.getItem("narrata.llm")).toContain("sk-123456789");
  });

  it("builds BYOK headers, and none without a key", () => {
    expect(llmHeaders()).toEqual({});
    saveLlmSettings({
      provider: "openai-compatible",
      model: "llama",
      apiKey: "k",
      baseUrl: "https://llm.vse.cz/v1",
      remember: false,
    });
    expect(llmHeaders()).toEqual({
      "x-llm-provider": "openai-compatible",
      "x-llm-model": "llama",
      "x-llm-key": "k",
      "x-llm-base-url": "https://llm.vse.cz/v1",
    });
  });

  it("ignores tampered or partial storage", () => {
    window.localStorage.setItem("narrata.llm", JSON.stringify({ provider: "evil", model: "m", apiKey: "k" }));
    expect(readLlmSettings()).toBeNull();
    window.localStorage.setItem("narrata.llm", "{not json");
    expect(readLlmSettings()).toBeNull();
  });

  it("never shows a whole key", () => {
    expect(maskKey("sk-ant-abcdefgh1234")).toBe("sk-a…1234");
    expect(maskKey("short")).toBe("••••");
  });
});

describe("LlmSettingsForm", () => {
  it("saves provider, model and key; refuses an empty key", () => {
    renderCs(<LlmSettingsForm />);
    fireEvent.click(screen.getByRole("button", { name: "Uložit" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Vyplňte poskytovatele, model a klíč.");
    fireEvent.change(screen.getByLabelText("API klíč"), { target: { value: "sk-ant-test-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Uložit" }));
    expect(readLlmSettings()).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      apiKey: "sk-ant-test-key",
    });
    expect(screen.getByText(/Aktivní: Anthropic, claude-sonnet-5-5, klíč sk-a…-key/)).toBeInTheDocument();
  });
});
