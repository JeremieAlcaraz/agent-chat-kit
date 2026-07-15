"use client";

import {
  loadPersistedNotes,
  savePersistedNotes,
  type NotesByContact,
} from "@/lib/contact-notes-storage";
import { useEffect, useState } from "react";

export function usePersistedContactNotes() {
  const [notesByContact, setNotesByContact] = useState<NotesByContact>({});
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    setNotesByContact(loadPersistedNotes(window.localStorage));
    setIsHydrated(true);
  }, []);

  useEffect(() => {
    if (isHydrated) {
      savePersistedNotes(window.localStorage, notesByContact);
    }
  }, [isHydrated, notesByContact]);

  return { isHydrated, notesByContact, setNotesByContact };
}
