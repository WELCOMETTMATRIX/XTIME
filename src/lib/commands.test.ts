import { describe, it, expect } from "vitest";
import { parseCommand } from "./commands";
describe("parseCommand", () => {
  it("viewer cap", () => expect(parseCommand("Show streams with fewer than 1,000 viewers")).toEqual({ type: "maxViewers", value: 1000 }));
  it("spanish", () => expect(parseCommand("Find streams in Spanish")).toEqual({ type: "language", code: "es" }));
  it("game", () => expect(parseCommand("Find live Fortnite streamers")).toEqual({ type: "game", query: "fortnite" }));
  it("next", () => expect(parseCommand("Go to the next streamer").type).toBe("next"));
  it("vods", () => expect(parseCommand("Show their past broadcasts").type).toBe("vods"));
  it("feed", () => expect(parseCommand("Return to the live feed").type).toBe("feed"));
});
describe("new voice commands", () => {
  it("wake word stripped", () => expect(parseCommand("Hey Anomalyxis, next").type).toBe("next"));
  it("make a clip", () => expect(parseCommand("Make a clip of this").type).toBe("clip"));
  it("clip that", () => expect(parseCommand("clip that").type).toBe("clip"));
  it("volume up", () => expect(parseCommand("turn it up")).toEqual({ type: "volume", dir: "up" }));
  it("close", () => expect(parseCommand("close this").type).toBe("close"));
  it("watch game", () => expect(parseCommand("watch Minecraft")).toEqual({ type: "game", query: "minecraft" }));
});
