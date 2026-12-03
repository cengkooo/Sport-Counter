import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";

describe("eventBus", () => {
  it("memanggil handler dengan payload", () => {
    const bus = createEventBus();
    const fn = vi.fn();
    bus.on("rep", fn);
    bus.emit("rep", { count: 1 });
    expect(fn).toHaveBeenCalledWith({ count: 1 });
  });

  it("unsubscribe menghentikan pemanggilan", () => {
    const bus = createEventBus();
    const fn = vi.fn();
    const unsub = bus.on("pose", fn);
    unsub();
    bus.emit("pose", {});
    expect(fn).not.toHaveBeenCalled();
  });

  it("once hanya terpanggil sekali", () => {
    const bus = createEventBus();
    const fn = vi.fn();
    bus.once("command", fn);
    bus.emit("command", 1);
    bus.emit("command", 2);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
