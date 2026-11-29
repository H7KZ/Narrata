import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// shared CI runners render the chat workspace several times slower than a laptop; findBy* waits longer
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
});

// jsdom has no modal dialogs; enough of the behaviour for unit tests (real browsers: tests/e2e)
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    this.open = false;
  },
});

// jsdom has no layout: "Otevřít data" scrolls with scrollIntoView
Element.prototype.scrollIntoView = function scrollIntoView() {};

// jsdom has no ResizeObserver (Radix measures controls with it)
if (!("ResizeObserver" in globalThis))
  Object.assign(globalThis, {
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
