import { GiftAssistant } from "@/examples/gift-assistant/GiftAssistant";
import { createContactContext } from "@/examples/gift-assistant/contact-context";
import { contacts } from "@/examples/gift-assistant/contact-domain";

export const metadata = { title: "Le chat du SDK · recette fonctionnelle" };

/** Convenient full-page entry to the existing assistant, using only a fictional contact. */
export default function ChatDemoPage() {
  const contact = contacts.find(contact => contact.id === "mila-demo")!;
  return <main className="sdk-chat-page"><GiftAssistant context={createContactContext(contact, contact.notes)} reviewedDemo /></main>;
}
