import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import cs from "../../messages/cs.json";

/** Renders with the Czech messages, as the app does by default. */
export function renderCs(ui: ReactElement) {
  return render(
    <NextIntlClientProvider locale="cs" messages={cs} timeZone="Europe/Prague">
      {ui}
    </NextIntlClientProvider>,
  );
}
