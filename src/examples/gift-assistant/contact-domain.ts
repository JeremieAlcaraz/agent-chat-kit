export type ContactNote = {
  id: string;
  label: string;
  detail: string;
};

export type Contact = {
  id: string;
  name: string;
  age: number;
  relationship: string;
  occupation: string;
  location: string;
  notes: ContactNote[];
};

export const contacts: Contact[] = [
  {
    id: "emilie-jacquemot",
    name: "Émilie Jacquemot",
    age: 26,
    relationship: "Friend and Thursday badminton partner",
    occupation: "Audioprosthetist",
    location: "Teyran, with her partner Tom",
    notes: [
      { id: "badminton", label: "Shared activity", detail: "Plays badminton together on Thursday evenings." },
      { id: "rabbits", label: "Animals", detail: "Has two rabbits: Arthut and Camellia." },
      { id: "pony", label: "Animals", detail: "Has a pony named Osmos, who is unwell with a red-blood-cell condition." },
      { id: "accessibility", label: "Accessibility", detail: "Is hard of hearing and wears hearing aids." },
    ],
  },
  {
    id: "mila-demo",
    name: "Mila (demo contact)",
    age: 29,
    relationship: "Fictional contact",
    occupation: "Illustrator",
    location: "Montpellier",
    notes: [{ id: "reading", label: "Interest", detail: "Enjoys illustrated books and independent bookstores." }],
  },
  {
    id: "noe-demo",
    name: "Noé (demo contact)",
    age: 31,
    relationship: "Fictional contact",
    occupation: "Baker",
    location: "Lunel",
    notes: [{ id: "coffee", label: "Interest", detail: "Experiments with specialty coffee at home." }],
  },
];
