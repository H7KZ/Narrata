import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import cs from "../../messages/cs.json";
import en from "../../messages/en.json";

type Tree = { [k: string]: string | Tree };

function keys(t: Tree, prefix = ""): string[] {
  return Object.entries(t).flatMap(([k, v]) =>
    typeof v === "string" ? [`${prefix}${k}`] : keys(v, `${prefix}${k}.`),
  );
}

describe("messages", () => {
  it("cs and en have exactly the same keys", () => {
    expect(keys(en as Tree).sort()).toEqual(keys(cs as Tree).sort());
  });

  it.each([
    ["cs", cs],
    ["en", en],
  ] as const)("every %s message is valid ICU and formats with sample values", (locale, messages) => {
    const errors: string[] = [];
    const t = createTranslator({
      locale,
      messages,
      onError: (e) => {
        errors.push(e.message);
      },
    });
    const sample = {
      count: 2,
      n: 1,
      provider: "P",
      model: "m",
      key: "k",
      label: "L",
      name: "N",
      names: "a",
      shown: 1,
      total: 2,
      found: "1",
      precision: 50,
      when: "1. 1. 2026",
      points: 7,
      max: 10,
      error: "e",
      point: "p",
      recall: 50,
      reviewed: 1,
      avg: 50,
      status: 500,
    };
    for (const k of keys(messages)) t(k as never, sample as never);
    expect(errors).toEqual([]);
  });
});
