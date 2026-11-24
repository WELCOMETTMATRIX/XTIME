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
