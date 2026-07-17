import test from "node:test";
import { defineChatPlugin } from "../dist/index.js";

type Context = { profile: { name: string } };
type Message = { parts: { text: string }[] };

const plugin = defineChatPlugin<string, { id: string }, Context, Message>({
  name: "readonly-observer",
  beforePrepare(input) {
    if (false) {
      // @ts-expect-error plugin observers cannot mutate canonical context
      input.context.profile.name = "mutated";
      // @ts-expect-error plugin observers cannot append messages
      input.messages.push({ parts: [] });
      // @ts-expect-error plugin observers cannot mutate nested message parts
      input.messages[0].parts[0].text = "mutated";
    }
  },
});

test("plugin preparation inputs are exposed as readonly", () => {
  plugin.beforePrepare?.({
    actor: "user-1",
    resource: { id: "project-1" },
    context: { profile: { name: "Apollo" } },
    messages: [],
    metadata: {},
  });
});
