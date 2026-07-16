"use client";

import { GiftAssistant } from "@/examples/gift-assistant/GiftAssistant";
import { createContactContext } from "@/examples/gift-assistant/contact-context";
import { contacts } from "@/examples/gift-assistant/contact-domain";
import { usePersistedContactNotes } from "@/examples/gift-assistant/use-persisted-contact-notes";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { SparklesIcon } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useState } from "react";

export default function Home() {
  const [selectedContactId, setSelectedContactId] = useState(contacts[0].id);
  const [assistantWidth, setAssistantWidth] = useState(460);
  const { isHydrated, notesByContact, setNotesByContact } = usePersistedContactNotes();
  const selectedContact = contacts.find((contact) => contact.id === selectedContactId) ?? contacts[0];
  const selectedNotes = notesByContact[selectedContact.id] ?? selectedContact.notes;
  const selectedContext = createContactContext(selectedContact, selectedNotes);

  function startAssistantResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = assistantWidth;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const update = (moveEvent: PointerEvent) => {
      const nextWidth = Math.min(Math.max(startWidth + startX - moveEvent.clientX, 360), window.innerWidth - 56);
      setAssistantWidth(nextWidth);
    };
    const stop = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", update);
      window.removeEventListener("pointerup", stop);
    };

    window.addEventListener("pointermove", update);
    window.addEventListener("pointerup", stop);
  }

  function addNote(contactId: string, detail: string) {
    setNotesByContact((current) => {
      const baseNotes = current[contactId] ?? contacts.find((contact) => contact.id === contactId)?.notes ?? [];
      return {
        ...current,
        [contactId]: [
          ...baseNotes,
          { id: `ai-note-${crypto.randomUUID()}`, label: "AI-added note", detail },
        ],
      };
    });
  }

  return (
    <main className="app-shell">
      <aside className="contact-list" aria-label="Contacts">
        <p className="eyebrow">Vercel AI SDK lab</p>
        <h1>People</h1>
        <p className="aside-copy">The app owns the contact state, chat component, streaming UI, and tool result rendering.</p>
        <div className="contact-buttons">
          {contacts.map((contact) => (
            <button
              className={contact.id === selectedContact.id ? "contact-button selected" : "contact-button"}
              key={contact.id}
              onClick={() => setSelectedContactId(contact.id)}
              type="button"
            >
              <span>{contact.name}</span>
              <small>{contact.relationship}</small>
            </button>
          ))}
        </div>
      </aside>

      <section className="contact-detail" aria-live="polite">
        <div className="contact-heading">
          <div>
            <p className="eyebrow">Selected contact</p>
            <h2>{selectedContact.name}</h2>
          </div>
          <Sheet>
            <SheetTrigger disabled={!isHydrated} render={<Button type="button" />}>
              <SparklesIcon data-icon="inline-start" />
              Open assistant
            </SheetTrigger>
            <SheetContent className="w-full max-w-none bg-white p-0 sm:max-w-none" side="right" style={{ maxWidth: "none", width: `${assistantWidth}px` }}>
              <div
                aria-label="Resize assistant panel"
                aria-orientation="vertical"
                className="sheet-resize-handle"
                onPointerDown={startAssistantResize}
                role="separator"
              />
              <SheetHeader className="sr-only">
                <SheetTitle>Gift assistant</SheetTitle>
                <SheetDescription>Chat about {selectedContact.name} and save relationship notes.</SheetDescription>
              </SheetHeader>
              <GiftAssistant context={selectedContext} key={selectedContext.id} onAddNote={addNote} />
            </SheetContent>
          </Sheet>
        </div>
        <dl className="profile-grid">
          <div><dt>Age</dt><dd>{selectedContact.age}</dd></div>
          <div><dt>Relationship</dt><dd>{selectedContact.relationship}</dd></div>
          <div><dt>Occupation</dt><dd>{selectedContact.occupation}</dd></div>
          <div><dt>Location</dt><dd>{selectedContact.location}</dd></div>
        </dl>

        <section className="notes" aria-labelledby="notes-title">
          <div className="section-heading">
            <div><p className="eyebrow">App-owned relationship state</p><h3 id="notes-title">Notes</h3></div>
            <span>{selectedNotes.length} notes</span>
          </div>
          <ul>
            {selectedNotes.map((note) => (
              <li key={note.id}><strong>{note.label}</strong><p>{note.detail}</p></li>
            ))}
          </ul>
        </section>
      </section>

    </main>
  );
}
