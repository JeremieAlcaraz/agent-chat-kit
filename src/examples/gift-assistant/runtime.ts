import {
  ChatResourceNotFoundError,
  defineChatRuntime,
} from "@jeremie/chat-core";
import { z } from "zod";
import {
  giftAssistantAdapter,
  type GiftAssistantResource,
} from "./adapter";
import { createContactContext } from "./contact-context";
import { contacts } from "./contact-domain";

export const giftAssistantResourceSchema = z.object({
  contactId: z.string().min(1),
});

export const giftAssistantRuntime = defineChatRuntime({
  adapter: giftAssistantAdapter,
  bridge: {
    loadContext({ resource }: { resource: GiftAssistantResource }) {
      const contact = contacts.find((candidate) => candidate.id === resource.contactId);
      if (!contact) {
        throw new ChatResourceNotFoundError(`Contact "${resource.contactId}" was not found.`);
      }

      return createContactContext(contact, contact.notes);
    },
  },
});
